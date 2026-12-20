import { useCopyText } from './useCopyText';
import React, { useEffect, useRef, useState } from 'react';
import type { AppMode, UserProfileVM } from '../types/viewModel';
import { GUOFENG_AVATAR_PRESETS, HAND_PAINTED_PORTRAITS, PlayerAvatar } from './Avatars';
import { formatAssetAmount, GoldCoinSVG, YuanbaoSVG } from './CurrencyUI';
import { OfflinePadIcon, SparkBoltIcon } from './GuofengIcons';
import { ModalShell } from './ModalShell';
import { CARD_BACKS, TABLE_THEMES, useThemePrefs } from '../utils/themePrefs';
import { soundEngine } from '../utils/audio';
import { useViewport } from '../utils/fullscreen';
import { getCareerRankMeta, type CareerRankMeta } from '../utils/careerRank';

export { getCareerRankMeta, type CareerRankMeta };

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
  const savedNoticeTimer = useRef<number | null>(null);
  const { copied: copiedUid, copy, manualCopy } = useCopyText();
  const handleCopyUid = () => {
    soundEngine.playClick();
    void copy(user.id);
  };
  const [maxMsg, setMaxMsg] = useState<string | null>(null);
  const [maxBusy, setMaxBusy] = useState(false);
  const [profileTab, setProfileTab] = useState<'avatar' | 'skins'>('avatar');
  const [themePrefs, setThemePrefs] = useThemePrefs();
  const vp = useViewport();
  const isCompactH = vp.height <= 450;
  const isUltraShortH = vp.height <= 400;
  const isPortrait = vp.width <= 520;
  const isCompactLandscape = isCompactH && !isPortrait;

  useEffect(() => () => {
    if (savedNoticeTimer.current !== null) window.clearTimeout(savedNoticeTimer.current);
  }, []);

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
    if (savedNoticeTimer.current !== null) window.clearTimeout(savedNoticeTimer.current);
    savedNoticeTimer.current = window.setTimeout(() => {
      savedNoticeTimer.current = null;
      setSavedNotice(false);
    }, 1800);
  };

  return (
    <ModalShell
      className="profile-modal"
      title="玩家档案与生涯中心"
      subtitle={isCompactH ? undefined : appMode === 'offline' ? '单机档案 · 个性化形象与牌桌皮肤' : `牌友编号 UID: ${shortUid}`}
      onClose={onClose}
      width={600}
      footer={
        <div
          className="profile-modal-footer"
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
              <span style={{ fontSize: 12, color: '#6ee7b7', fontWeight: 700 }}>✓ 已登记</span>
            ) : (
              <button
                type="button"
                className="btn-gold"
                style={{ padding: isCompactH ? '4px 12px' : '6px 14px', fontSize: 12 }}
                onClick={() => {
                  soundEngine.playClick();
                  onClose();
                  onOpenRealName?.();
                }}
              >
                实名与联机时长
              </button>
            )
          ) : (
            <span style={{ fontSize: 11.5, color: '#a7f3d0', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <OfflinePadIcon size={14} /> 单机档案本机自动保存
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onLogout();
            }}
            className="btn-red"
            style={{ padding: isCompactH ? '4px 16px' : '6px 18px', fontSize: 12 }}
          >
            退出 / 切换模式
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: isUltraShortH ? 4 : isCompactH ? 6 : 10 }}>
        {/* Top Profile + Career Stats (Warm Rosewood Lacquer Base + Imperial Jade Portrait Frame) */}
        <div
          style={{
            display: 'flex',
            flexDirection: isPortrait ? 'column' : 'row',
            alignItems: isPortrait ? 'stretch' : 'center',
            gap: isPortrait ? 8 : isUltraShortH ? 8 : isCompactH ? 10 : 14,
            background: 'rgba(18, 6, 4, 0.56)',
            border: '1px solid rgba(230,182,71,0.34)',
            boxShadow: 'inset 0 1px 0 rgba(255, 240, 196, 0.14)',
            borderRadius: 12,
            padding: isUltraShortH ? '4px 9px' : isCompactH ? '6px 10px' : isPortrait ? '10px 10px' : '11px 12px',
          }}
        >
          {isPortrait ? (
            <>
              {/* Portrait Row 1: Avatar + Nickname Input + Career Rank Pill on the same line (zero right void!) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
                <PlayerAvatar seed={avatar} name={nickname} size={46} isDealer frameTier="jade" />
                <input
                  type="text"
                  maxLength={14}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      handleSave();
                    }
                  }}
                  style={{
                    flex: 1,
                    minWidth: 90,
                    height: 32,
                    borderRadius: 8,
                    border: '1px solid rgba(230,182,71,0.45)',
                    background: 'rgba(0,0,0,0.45)',
                    color: '#fff8ea',
                    padding: '0 9px',
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                />
                <div
                  title={`生涯荣誉段位：${careerRank.title}（${wins}胜）`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    flexShrink: 0,
                    background: careerRank.bg,
                    border: `1px solid ${careerRank.border}`,
                    borderRadius: 999,
                    padding: '2px 8px 2px 4px',
                    boxShadow: '0 2px 5px rgba(0,0,0,0.45)',
                  }}
                >
                  <img
                    src={careerRank.art}
                    alt={careerRank.title}
                    draggable={false}
                    decoding="async"
                    loading="lazy"
                    style={{ width: 22, height: 22, objectFit: 'contain', display: 'block' }}
                  />
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: careerRank.color, whiteSpace: 'nowrap' }}>
                    {careerRank.title}
                  </span>
                </div>
              </div>
              {/* Portrait Row 2: Action buttons */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', width: '100%' }}>
                <button
                  type="button"
                  onClick={handleSave}
                  className="btn-gold"
                  style={{ padding: '4px 13px', fontSize: 11.5, minHeight: 28, flex: '1 1 0', minWidth: 0 }}
                >
                  {savedNotice ? '✓ 已保存' : '保存资料'}
                </button>
                {appMode === 'online' && (
                  <button
                    type="button"
                    onClick={handleCopyUid}
                    className="btn-wood"
                    style={{ padding: '4px 10px', fontSize: 10.5, minHeight: 28, flex: '1 1 0', minWidth: 0 }}
                    title={`完整 ID: ${user.id}`}
                  >
                    {copiedUid ? '✓ 已复制' : '复制 UID'}
                  </button>
                )}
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
                      padding: '4px 10px',
                      fontSize: 10.5,
                      minHeight: 28,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                      flex: '1 1 0',
                      minWidth: 0,
                    }}
                  >
                    <SparkBoltIcon size={11} />
                    {maxBusy ? '补满中...' : '测试一键拉满'}
                  </button>
                )}
              </div>
              {/* Portrait Row 3: Assets & Career stats */}
              <div style={{ display: 'flex', gap: 10, fontSize: 11.5, color: '#e6d3ad', flexWrap: 'wrap', alignItems: 'center', fontVariantNumeric: 'tabular-nums' }}>
                <span
                  title={`${user.coins.toLocaleString()} 金币`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#ffe57f', fontWeight: 800 }}
                >
                  <GoldCoinSVG size={14} />
                  {formatAssetAmount(user.coins)} 金币
                </span>
                <span
                  title={`${user.roomCards.toLocaleString()} 元宝`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fef08a', fontWeight: 800 }}
                >
                  <YuanbaoSVG size={15} />
                  {formatAssetAmount(user.roomCards)} 元宝
                </span>
                <span>总局数 {games}</span>
                <span>胜率 {winRate}</span>
              </div>
              {maxMsg && <div style={{ fontSize: 11, color: '#86efac' }}>{maxMsg}</div>}
            </>
          ) : (
            <>
              <PlayerAvatar seed={avatar} name={nickname} size={isUltraShortH ? 38 : isCompactH ? 44 : 56} isDealer frameTier="jade" />
              <div style={{ flex: 1, minWidth: 180, display: 'flex', flexDirection: 'column', gap: isUltraShortH ? 2 : isCompactH ? 3 : 5 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    maxLength={14}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleSave();
                      }
                    }}
                    style={{
                      flex: 1,
                      minWidth: 120,
                      height: isUltraShortH ? 25 : isCompactH ? 28 : 32,
                      borderRadius: 8,
                      border: '1px solid rgba(230,182,71,0.45)',
                      background: 'rgba(0,0,0,0.45)',
                      color: '#fff8ea',
                      padding: '0 10px',
                      fontSize: isCompactH ? 12 : 13,
                      fontWeight: 700,
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleSave}
                    className="btn-gold"
                    style={{ padding: isCompactH ? '3.5px 12px' : '5px 14px', fontSize: 12 }}
                  >
                    {savedNotice ? '✓ 已保存' : '保存资料'}
                  </button>
                  {appMode === 'online' && (
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      className="btn-wood"
                      style={{ padding: isCompactH ? '3px 9px' : '4px 10px', fontSize: 10.5 }}
                      title={`完整 ID: ${user.id}`}
                    >
                      {copiedUid ? '✓ 已复制' : '复制 UID'}
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', gap: isCompactH ? 8 : 10, fontSize: isCompactH ? 11 : 11.5, color: '#e6d3ad', flexWrap: 'wrap', alignItems: 'center', fontVariantNumeric: 'tabular-nums' }}>
                  <span
                    title={`${user.coins.toLocaleString()} 金币`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#ffe57f', fontWeight: 800 }}
                  >
                    <GoldCoinSVG size={14} />
                    {formatAssetAmount(user.coins)} 金币
                  </span>
                  <span
                    title={`${user.roomCards.toLocaleString()} 元宝`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fef08a', fontWeight: 800 }}
                  >
                    <YuanbaoSVG size={15} />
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
                        padding: '2.5px 9px',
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
                {maxMsg && <div style={{ fontSize: 10.5, color: '#86efac' }}>{maxMsg}</div>}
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
                  decoding="async"
                  loading="lazy"
                  style={{
                    width: isUltraShortH ? 28 : isCompactH ? 34 : 44,
                    height: isUltraShortH ? 28 : isCompactH ? 34 : 44,
                    objectFit: 'contain',
                    display: 'block',
                    filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.62))',
                  }}
                />
                <span
                  style={{
                    fontSize: 9.5,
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
            </>
          )}
        </div>

        {/* 2 Gilded Segmented Tabs (matching SettingsModal — eliminates 313px scroll wall!) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: 5,
            padding: isCompactH ? 2 : 3,
            borderRadius: 11,
            background: 'rgba(12, 5, 3, 0.62)',
            border: '1px solid rgba(236, 190, 82, 0.34)',
          }}
        >
          {(
            [
              ['avatar', '角色立绘与印章'],
              ['skins', '牌桌皮肤与牌背'],
            ] as const
          ).map(([id, label]) => {
            const active = profileTab === id;
            return (
              <button
                key={id}
                type="button"
                className="segmented-tab-btn"
                data-active={active ? 'true' : undefined}
                onClick={() => {
                  soundEngine.playClick();
                  setProfileTab(id);
                }}
                style={{
                  padding: isUltraShortH ? '2px 8px' : isCompactH ? '3.5px 8px' : '5.5px 8px',
                  minHeight: isUltraShortH ? 24 : 28,
                  fontSize: isUltraShortH ? 11.5 : 12,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Tab 1: 角色立绘与印章 */}
        {profileTab === 'avatar' && (
          <div key="profile-avatar" className="tab-panel-fade" style={{ display: 'flex', flexDirection: 'column', gap: isUltraShortH ? 4 : isCompactH ? 6 : 10 }}>
            {/* 6 Hand-Painted Character Portraits */}
            <div>
              <div style={{ fontSize: isUltraShortH ? 10.5 : isCompactH ? 11 : 11.5, color: '#e6b647', fontWeight: 700, marginBottom: isUltraShortH ? 2 : isCompactH ? 3 : 4 }}>
                手绘国风角色立绘肖像（6款）
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isCompactLandscape ? 'repeat(6, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))',
                  gap: isUltraShortH ? 4 : isCompactH ? 5 : 6,
                }}
              >
                {HAND_PAINTED_PORTRAITS.map((p) => {
                  const active = avatar === p.id || (!avatar && p.id === 'portrait-player');
                  return (
                    <button
                      key={p.id}
                      type="button"
                      title={`${p.title} · ${p.tag}`}
                      onClick={() => {
                        soundEngine.playClick();
                        setAvatar(p.id);
                      }}
                      style={{
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: isUltraShortH ? 1 : 2,
                        padding: isUltraShortH ? '3px 2px 2px' : isCompactLandscape ? '4px 2px 3px' : '6px 4px 5px',
                        borderRadius: 10,
                        border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.28)',
                        background: active ? 'rgba(180,115,22,0.36)' : 'rgba(18, 6, 4, 0.54)',
                      }}
                    >
                      <PlayerAvatar seed={p.id} name={p.title} size={isUltraShortH ? 28 : isCompactLandscape ? 34 : 44} />
                      <span
                        style={{
                          fontSize: isCompactLandscape ? 10 : 10.5,
                          fontWeight: 800,
                          color: '#fff6df',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          maxWidth: '100%',
                        }}
                      >
                        {p.title}
                      </span>
                      {active ? (
                        <span
                          style={{
                            background: 'linear-gradient(180deg, #dc2626, #7f1d1d)',
                            border: '1px solid #fde047',
                            color: '#fff7d6',
                            fontSize: 8.5,
                            fontWeight: 900,
                            padding: '0 6px',
                            borderRadius: 999,
                            lineHeight: '14px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          ✓ 使用中
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: 9,
                            color: '#d7c094',
                            lineHeight: '14px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            maxWidth: '100%',
                          }}
                        >
                          {p.tag}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 8 Classical Guofeng Seal Presets */}
            <div>
              <div style={{ fontSize: isUltraShortH ? 10.5 : isCompactH ? 11 : 11.5, color: '#e6b647', fontWeight: 700, marginBottom: isUltraShortH ? 2 : isCompactH ? 3 : 4 }}>
                古典国风印章头像
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isPortrait ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
                  gap: isUltraShortH ? 3.5 : isCompactH ? 4 : 6,
                }}
              >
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
                        justifyContent: 'space-between',
                        gap: 5,
                        padding: isUltraShortH ? '2px 5px' : isCompactH ? '3px 6px' : '5px 8px',
                        borderRadius: 9,
                        border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.25)',
                        background: active ? 'rgba(180,115,22,0.34)' : 'rgba(18, 6, 4, 0.54)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: isUltraShortH ? 4 : 6, minWidth: 0 }}>
                        <PlayerAvatar seed={p.id} name={p.label} size={isUltraShortH ? 18 : isCompactH ? 20 : 24} />
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: '#fff6df', whiteSpace: 'nowrap' }}>
                          {p.title}
                        </span>
                      </span>
                      {active && (
                        <span style={{ fontSize: 9.5, fontWeight: 900, color: '#fde047', flexShrink: 0 }}>✓</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: 牌桌皮肤与牌背 */}
        {profileTab === 'skins' && (
          <div key="profile-skins" className="tab-panel-fade" style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '1fr 1fr', gap: isCompactH ? 8 : 10 }}>
            <div>
              <div style={{ fontSize: 11.5, color: '#e6b647', fontWeight: 700, marginBottom: 5 }}>
                牌桌国风皮肤（3款）
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 5 : 6 }}>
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
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: isCompactH ? '5px 8px' : '7px 9px',
                        borderRadius: 9,
                        border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.26)',
                        background: active ? 'rgba(180,115,22,0.3)' : 'rgba(18, 6, 4, 0.54)',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <img
                          src={thumbSrc}
                          alt={t.name}
                          draggable={false}
                          decoding="async"
                          loading="lazy"
                          style={{
                            width: 44,
                            height: 26,
                            borderRadius: 6,
                            objectFit: 'cover',
                            border: active ? '1.5px solid #fde047' : '1px solid rgba(245,203,92,0.72)',
                            boxShadow: '0 2px 6px rgba(0,0,0,0.55)',
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 800, color: '#fff6df' }}>{t.name}</div>
                          <div style={{ fontSize: 9.5, color: '#cbb78e' }}>{t.desc}</div>
                        </div>
                      </div>
                      {active && (
                        <span style={{ fontSize: 10, fontWeight: 900, color: '#fde047', flexShrink: 0 }}>使用中</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11.5, color: '#e6b647', fontWeight: 700, marginBottom: 5 }}>
                字牌牌背纹样（2款）
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 5 : 6 }}>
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
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: isCompactH ? '5px 8px' : '7px 9px',
                        borderRadius: 9,
                        border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.26)',
                        background: active ? 'rgba(180,115,22,0.32)' : 'rgba(18, 6, 4, 0.54)',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                        <img
                          src={backThumb}
                          alt={b.name}
                          draggable={false}
                          decoding="async"
                          loading="lazy"
                          style={{
                            width: 24,
                            height: isCompactH ? 38 : 44,
                            borderRadius: 4,
                            objectFit: 'cover',
                            border: active ? '1.5px solid #fde047' : '1px solid rgba(245,203,92,0.72)',
                            boxShadow: '0 2px 6px rgba(0,0,0,0.6)',
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 800, color: '#fff6df' }}>{b.name}</div>
                          <div style={{ fontSize: 9.5, color: '#cbb78e' }}>{b.desc}</div>
                        </div>
                      </div>
                      {active && (
                        <span style={{ fontSize: 10, fontWeight: 900, color: '#fde047', flexShrink: 0 }}>使用中</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
      {manualCopy}
    </ModalShell>
  );
};
