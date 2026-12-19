import React, { useEffect, useState } from 'react';
import { TileSVG } from './TileSVG';
import { GoldCoinSVG, YuanbaoSVG } from './CurrencyUI';
import {
  BronzeCornerClasps,
  CloudPedestalHaloSVG,
  FullscreenIcon,
  MusicIcon,
  OfflinePadIcon,
  OnlineGlobeIcon,
  SettingsIcon,
} from './GuofengIcons';
import { ServerConfigControl } from './ServerConfigControl';
import { ModalShell } from './ModalShell';
import { AmbientDust3D } from './AmbientDust3D';
import { getSavedToken } from '../services/api';
import { APP_VERSION } from '../services/updater';
import { AudioSettings, soundEngine } from '../utils/audio';
import { useFullscreen, useViewport } from '../utils/fullscreen';

function documentUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const notices = [
  {
    title: '用户服务说明',
    url: documentUrl(import.meta.env.VITE_USER_AGREEMENT_URL),
    sections: [
      ['单机游玩', '选择单机模式即可与电脑对局，无需注册或勾选联机同意项。已有本机存档时，可以继续上次的单机对局。'],
      ['联机登录', '游客一键进入会在当前服务器创建新的游客资料。也可以注册账号，之后用账号和密码登录。登录页的“服务器”可切换联机地址，各服务器分别保存登录凭证。'],
      ['房间与对局', '联机后可以匹配或与好友约局。同房玩家能看到你的昵称、头像和公开的出牌操作，也能收到你发送的聊天消息。'],
      ['切换模式', '从联机切到单机会保留本机登录凭证。切回联机时，应用会尝试用已有凭证恢复登录。'],
    ],
  },
  {
    title: '隐私说明',
    url: documentUrl(import.meta.env.VITE_PRIVACY_POLICY_URL),
    sections: [
      ['账号与游客', '账号登录会向所选服务器发送账号和密码。注册还会发送昵称，留空时使用账号作为昵称。服务器加盐计算并保存密码摘要。游客登录由服务器生成游客编号和昵称。'],
      ['登录与本机存储', '登录成功后，应用在本机保存访问令牌和刷新令牌，用于身份验证。再次启动时可能自动恢复联机登录。本机还会保存服务器地址、上次使用的模式、音效和主题设置。'],
      ['单机数据', '单机昵称、战绩和未完成的对局保存在本机。清除应用或网站数据可能导致这些记录和游客登录凭证丢失。'],
      ['房间语音', '在联机牌桌按住“按住说话”时，应用会请求使用麦克风。松开发送，录满 15 秒会自动发送。要取消，请在录满前上滑至出现取消提示后松开。服务器将录音、音频格式和时长转发给同房玩家，玩家可以回放。'],
    ],
  },
];

const noticeLinkStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', minHeight: 40, padding: '0 4px',
  color: '#ffe28c', fontSize: 13, fontWeight: 700, textDecoration: 'underline',
  textUnderlineOffset: 4, whiteSpace: 'nowrap',
};

interface LoginScreenProps {
  loading: boolean;
  error: string | null;
  audio: AudioSettings;
  onUpdateAudio: (patch: Partial<AudioSettings>) => void;
  initialMode?: 'online' | 'offline';
  defaultOfflineNickname?: string;
  hasSavedOfflineMatch?: boolean;
  onGuestLogin: () => Promise<void>;
  onAccountLogin: (username: string, password: string) => Promise<void>;
  onRegister: (username: string, password: string, nickname: string) => Promise<void>;
  onEnterOfflineLobby: (nickname?: string) => void;
  onResumeOfflineMatch?: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  loading,
  error,
  audio,
  onUpdateAudio,
  initialMode = 'online',
  defaultOfflineNickname = '攸县单机客',
  hasSavedOfflineMatch = false,
  onGuestLogin,
  onAccountLogin,
  onRegister,
  onEnterOfflineLobby,
  onResumeOfflineMatch,
}) => {
  const [entryMode, setEntryMode] = useState<'online' | 'offline'>(initialMode);
  const [authDialog, setAuthDialog] = useState<'login' | 'register' | 'server' | 'offlineNick' | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [offlineNickname, setOfflineNickname] = useState(defaultOfflineNickname);
  const [agreed, setAgreed] = useState(false);
  const [notice, setNotice] = useState<(typeof notices)[number] | null>(null);
  const noticeTrigger = React.useRef<HTMLButtonElement | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setLocalError(null);
  }, [authDialog]);

  const vp = useViewport();
  const compactEntry = vp.isUltraShort || (vp.isNarrowPortrait && vp.height <= 640);
  const fs = useFullscreen();
  const bgmOn = audio.bgmEnabled && !audio.muted;

  const ensureAgreed = (): boolean => {
    if (!agreed) {
      setLocalError('请先阅读并勾选同意，再联机');
      return false;
    }
    return true;
  };

  const closeNotice = () => {
    setNotice(null);
    noticeTrigger.current?.focus();
  };

  const handleGuestStart = async () => {
    setLocalError(null);
    if (!ensureAgreed()) return;
    soundEngine.playClick();
    await onGuestLogin();
  };

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!ensureAgreed()) return;
    if (!username.trim() || !password.trim()) {
      setLocalError('请输入账号与密码');
      return;
    }
    soundEngine.playClick();
    if (authDialog === 'login') {
      await onAccountLogin(username.trim(), password);
    } else if (authDialog === 'register') {
      await onRegister(username.trim(), password, nickname.trim() || username.trim());
    }
  };

  const handleOfflineNicknameSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    soundEngine.playClick();
    setOfflineNickname(offlineNickname.trim() || defaultOfflineNickname);
    setAuthDialog(null);
  };

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding:
          'max(8px, var(--safe-top)) max(16px, var(--safe-right)) max(6px, var(--safe-bottom)) max(16px, var(--safe-left))',
        overflowX: 'hidden',
        overflowY: 'auto',
        position: 'relative',
        backgroundColor: '#160906',
        backgroundImage: `radial-gradient(ellipse at 50% 45%, rgba(20, 10, 6, 0.14) 0%, rgba(12, 5, 3, 0.56) 72%, rgba(8, 3, 2, 0.84) 100%), url(./art/login_bg.webp)`,
        backgroundSize: 'cover',
        backgroundPosition: 'center center',
      }}
    >
      <AmbientDust3D />
      {/* Floating Top Minimal Game HUD (no web bar!) */}
      <div
        style={{
          position: 'relative',
          zIndex: 4,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          flexShrink: 0,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: vp.height <= 450 ? 0 : 6,
            background:
              vp.height <= 450
                ? 'transparent'
                : 'linear-gradient(180deg, rgba(46, 20, 10, 0.88) 0%, rgba(18, 7, 3, 0.92) 100%)',
            border: vp.height <= 450 ? 'none' : '1px solid rgba(242, 196, 86, 0.44)',
            boxShadow: vp.height <= 450 ? undefined : 'inset 0 1px 0 rgba(255, 236, 188, 0.22)',
            borderRadius: 999,
            padding: vp.height <= 450 ? '2px 0' : '3px 10px 3px 5px',
            fontSize: 10.5,
            color: '#f5deb3',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              background: 'linear-gradient(180deg, #dc2626, #7f1d1d)',
              border: '1px solid #fde047',
              borderRadius: 999,
              padding: '1px 7px',
              color: '#fff7d6',
              fontWeight: 900,
              fontSize: 10,
              boxShadow: '0 2px 8px rgba(0,0,0,0.55)',
            }}
          >
            18+
          </span>
          <span
            className="compact-hide-sm"
            style={{ whiteSpace: 'nowrap' }}
          >
            {vp.width <= 430 ? '攸县正宗碰胡' : '湖南株洲 · 攸县正宗四人碰胡子'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              color: '#fef08a',
              background: 'rgba(18, 8, 5, 0.62)',
              border: '1px solid rgba(242, 196, 86, 0.42)',
              borderRadius: 999,
              padding: '3px 10px',
            }}
          >
            {import.meta.env.DEV && '测试版 '}v{APP_VERSION}
          </span>
          <button
            type="button"
            title={bgmOn ? '关闭音乐' : '开启国风音乐'}
            onClick={() => {
              soundEngine.playClick();
              onUpdateAudio({ bgmEnabled: !audio.bgmEnabled, muted: false });
            }}
            className="game-orb-btn"
            style={{ width: 28, height: 28, opacity: bgmOn ? 1 : 0.55 }}
          >
            <MusicIcon size={14} muted={!bgmOn} />
          </button>
          {fs.supported && (
            <button
              type="button"
              title={fs.isFullscreen ? '退出全屏' : '一键全屏横屏'}
              onClick={() => {
                soundEngine.playClick();
                fs.toggleFullscreen();
              }}
              className="game-orb-btn"
              style={{ width: 28, height: 28 }}
            >
              <FullscreenIcon size={13} active={fs.isFullscreen} />
            </button>
          )}
        </div>
      </div>

      {/* Main Scenic Split: Floating Brand Crest (Left) + Floating Tactile Game Buttons (Right) */}
      <div
        style={{
          position: 'relative',
          zIndex: 4,
          flex: 1,
          display: 'flex',
          flexDirection: vp.isNarrowPortrait ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: vp.isNarrowPortrait ? 'center' : 'space-around',
          gap: compactEntry ? 12 : 'clamp(16px, 4vw, 48px)',
          padding: '4px 0',
        }}
      >
        {/* Left Floating Brand Emblem over Scenic Background */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            maxWidth: vp.isUltraShort ? 300 : 460,
          }}
        >
          {/* Floating Fan of Jade Zipai Tiles + Glowing Auspicious Cloud Pedestal */}
          <div
            style={{
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              marginBottom: vp.isUltraShort ? 2 : 4,
            }}
          >
            <div
              className="login-fan-breathe-3d"
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                height: compactEntry ? 74 : 96,
                position: 'relative',
                zIndex: 2,
                filter: 'drop-shadow(0 12px 18px rgba(0,0,0,0.68))',
              }}
            >
              <div style={{ transform: 'rotate(-16deg) translateY(8px)', marginRight: -9 }}>
                <TileSVG value={2} isBig={true} width={vp.isUltraShort ? 29 : 35} />
              </div>
              <div style={{ transform: 'rotate(-6deg) translateY(2px)', marginRight: -7, zIndex: 2 }}>
                <TileSVG value={7} isBig={true} width={vp.isUltraShort ? 34 : 41} highlighted />
              </div>
              <div style={{ transform: 'rotate(6deg) translateY(2px)', marginRight: -7, zIndex: 3 }}>
                <TileSVG value={10} isBig={true} width={vp.isUltraShort ? 34 : 41} highlighted />
              </div>
              <div style={{ transform: 'rotate(16deg) translateY(8px)', zIndex: 1 }}>
                <TileSVG value={1} isBig={false} width={vp.isUltraShort ? 29 : 35} />
              </div>
            </div>
            <div style={{ marginTop: -12, position: 'relative', zIndex: 1 }}>
              {/* Pure Soft Radial Warm-Gold Cloud-Qi Aura (zero hard geometric oval border!) */}
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  transform: 'translate(-50%, -46%)',
                  width: vp.isUltraShort ? 190 : 248,
                  height: vp.isUltraShort ? 38 : 48,
                  borderRadius: '50%',
                  background:
                    'radial-gradient(ellipse at center, rgba(254, 240, 138, 0.32) 0%, rgba(234, 150, 28, 0.14) 44%, transparent 74%)',
                  pointerEvents: 'none',
                }}
              />
              <CloudPedestalHaloSVG width={vp.isUltraShort ? 165 : 210} />
            </div>
          </div>

          {/* Embossed Imperial Gilded Calligraphy Brand Plaque + Song/Ming Imperial Finial Canopy */}
          <div style={{ position: 'relative', display: 'inline-flex', marginTop: vp.isUltraShort ? 10 : 14 }}>
            <img
              src="./art/login_title_canopy.webp"
              alt=""
              aria-hidden="true"
              draggable={false}
              decoding="async"
              style={{
                position: 'absolute',
                top: vp.isUltraShort ? -19 : -23,
                left: '50%',
                transform: 'translateX(-50%)',
                height: vp.isUltraShort ? 28 : 34,
                width: 'auto',
                objectFit: 'contain',
                pointerEvents: 'none',
                zIndex: 4,
                filter: 'drop-shadow(0 3px 6px rgba(0, 0, 0, 0.78))',
              }}
            />
            <div
              className="login-plaque-sheen"
              style={{
                position: 'relative',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 9,
                padding: vp.isUltraShort ? '4px 16px 5px 12px' : '6px 20px 7px 14px',
                borderRadius: 14,
                background:
                  'linear-gradient(180deg, rgba(52, 20, 10, 0.9) 0%, rgba(20, 7, 3, 0.94) 100%)',
                border: '1.5px solid rgba(245, 203, 92, 0.72)',
                boxShadow:
                  '0 8px 24px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 236, 188, 0.34), 0 0 26px rgba(245, 190, 68, 0.24)',
              }}
            >
            <BronzeCornerClasps color="#fde68a" />
            {/* Hand-Carved Stone-Cut Zhuwen 「湘」 Seal with Cloud-Mist Feathered Halo */}
            <span
              style={{
                position: 'relative',
                width: vp.isUltraShort ? 27 : 31,
                height: vp.isUltraShort ? 27 : 31,
                borderRadius: 5,
                background:
                  'radial-gradient(circle at 32% 28%, #d4261f 0%, #991614 58%, #5e0908 100%)',
                border: '1.5px solid rgba(254, 240, 138, 0.92)',
                color: '#fff6d6',
                fontFamily: 'var(--font-serif)',
                fontSize: vp.isUltraShort ? 15 : 17,
                fontWeight: 900,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow:
                  '0 4px 12px rgba(0,0,0,0.68), 0 0 14px rgba(184, 29, 24, 0.45), inset 0 0 0 1.5px rgba(254,240,138,0.42)',
                transform: 'rotate(-5deg)',
                clipPath: 'polygon(3% 0%, 96% 2%, 100% 94%, 94% 100%, 2% 98%, 0% 6%)',
              }}
            >
              湘
            </span>
            <h1
              className="gold-text"
              style={{
                margin: 0,
                fontFamily: 'var(--font-serif)',
                fontSize: vp.isUltraShort ? 24 : 'clamp(24px, 3.2vw, 38px)',
                fontWeight: 900,
                letterSpacing: vp.isUltraShort ? 2 : 3,
                lineHeight: 1.12,
                whiteSpace: 'nowrap',
                filter:
                  'drop-shadow(0 3px 0 rgba(58, 18, 5, 0.94)) drop-shadow(0 8px 18px rgba(0, 0, 0, 0.92))',
              }}
            >
              湘韵·闲逸碰胡
            </h1>
            </div>
          </div>

          {/* Authentic Xianyi Penghu Rule Highlight Strip */}
          {!compactEntry && (
            <div
              style={{
                marginTop: 7,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 12px',
                borderRadius: 999,
                background: 'rgba(12, 46, 32, 0.72)',
                border: '1px solid rgba(110, 231, 183, 0.42)',
                color: '#d1fae5',
                fontSize: 10.5,
                fontWeight: 700,
                letterSpacing: 0.4,
                whiteSpace: 'nowrap',
              }}
            >
              <span>四人闲逸规则</span>
              <span style={{ opacity: 0.55 }}>·</span>
              <span>三大四清</span>
              <span style={{ opacity: 0.55 }}>·</span>
              <span>五福主动报警</span>
              <span style={{ opacity: 0.55 }}>·</span>
              <span>双龙即止</span>
            </div>
          )}

          {import.meta.env.DEV && <div
            style={{
              marginTop: 7,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 12px',
              borderRadius: 999,
              background: 'linear-gradient(90deg, rgba(28,11,6,0.78), rgba(62,24,10,0.86), rgba(28,11,6,0.78))',
              border: '1px solid rgba(250, 212, 108, 0.58)',
              boxShadow: '0 4px 14px rgba(0,0,0,0.52)',
              fontSize: 11,
              color: '#fff3c4',
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            <span>测试资产</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#fde047', fontWeight: 900 }}>
              <GoldCoinSVG size={13} /> 9.99亿金币
            </span>
            <span style={{ opacity: 0.7 }}>+</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#fde047', fontWeight: 900 }}>
              <YuanbaoSVG size={14} /> 999.9万元宝
            </span>
          </div>}
        </div>

        {/* Right Floating Native Game Action Stack (NO heavy black web card!) */}
        <div
          style={{
            width: 'min(330px, 100%)',
            minWidth: 'min(276px, 100%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'stretch',
            gap: compactEntry ? 6 : 11,
          }}
        >
          {/* Floating Translucent Jade/Crimson Dual-Mode Switcher Pills */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 8,
              padding: 4,
              borderRadius: 16,
              background: 'linear-gradient(180deg, rgba(44, 19, 10, 0.9) 0%, rgba(18, 7, 3, 0.94) 100%)',
              border: '1px solid rgba(242, 196, 86, 0.46)',
              boxShadow: '0 8px 22px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255, 236, 188, 0.24)',
            }}
          >
            <button
              type="button"
              className="tactile-pill"
              onClick={() => {
                soundEngine.playClick();
                setEntryMode('online');
                setLocalError(null);
              }}
              style={{
                padding: vp.isUltraShort ? '6px 6px' : '8px 8px',
                borderRadius: 12,
                border: entryMode === 'online' ? '1.5px solid #fde047' : '1px solid transparent',
                background:
                  entryMode === 'online'
                    ? 'linear-gradient(180deg, rgba(168,26,28,0.95), rgba(92,12,14,0.98))'
                    : 'transparent',
                boxShadow:
                  entryMode === 'online'
                    ? '0 3px 0 rgba(56,6,6,0.9), inset 0 1px 0 rgba(255,235,175,0.35)'
                    : 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 1,
              }}
            >
              <span
                style={{
                  fontSize: 13.5,
                  fontWeight: 900,
                  color: entryMode === 'online' ? '#fff7d6' : '#d7c094',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <OnlineGlobeIcon size={15} /> 联机模式
              </span>
              <span style={{ fontSize: 9.5, color: entryMode === 'online' ? '#fde68a' : '#b8a27a' }}>
                好友约局 · 实时茶楼
              </span>
            </button>

            <button
              type="button"
              className="tactile-pill"
              onClick={() => {
                soundEngine.playClick();
                setEntryMode('offline');
                setLocalError(null);
              }}
              style={{
                padding: vp.isUltraShort ? '6px 6px' : '8px 8px',
                borderRadius: 12,
                border: entryMode === 'offline' ? '1.5px solid #6ee7b7' : '1px solid transparent',
                background:
                  entryMode === 'offline'
                    ? 'linear-gradient(180deg, rgba(16,104,68,0.95), rgba(8,52,34,0.98))'
                    : 'transparent',
                boxShadow:
                  entryMode === 'offline'
                    ? '0 3px 0 rgba(4,32,20,0.9), inset 0 1px 0 rgba(209,250,229,0.35)'
                    : 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 1,
              }}
            >
              <span
                style={{
                  fontSize: 13.5,
                  fontWeight: 900,
                  color: entryMode === 'offline' ? '#ecfdf5' : '#d7c094',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <OfflinePadIcon size={15} /> 单机模式
              </span>
              <span style={{ fontSize: 9.5, color: entryMode === 'offline' ? '#a7f3d0' : '#b8a27a' }}>
                免联网 · 断点续玩
              </span>
            </button>
          </div>

          {/* Primary Chunky 3D Embossed Hero Game Button */}
          {entryMode === 'online' ? (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={handleGuestStart}
                className="game-plaque-btn animate-pulse-gold"
                style={{
                  position: 'relative',
                  height: vp.isUltraShort ? 46 : 54,
                  background: 'linear-gradient(180deg, #fae89e 0%, #e5ae32 52%, #ab6a0a 100%)',
                  border: '1.5px solid #f7dc88',
                  boxShadow:
                    '0 5px 0 #5e3505, 0 12px 28px rgba(0,0,0,0.68), inset 0 1.5px 0 rgba(255,250,224,0.8)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <BronzeCornerClasps color="#6b3406" />
                <span
                  style={{
                    fontFamily: 'var(--font-serif)',
                    fontSize: vp.isUltraShort ? 18 : 21,
                    fontWeight: 900,
                    letterSpacing: 3,
                    color: '#2e1004',
                  }}
                >
                  {loading ? '正在进入茶楼...' : getSavedToken() ? '恢复联机登录' : '游客一键进入'}
                </span>
                <span style={{ fontSize: 10, fontWeight: 800, color: '#5c260a', marginTop: -1 }}>
                  快速匹配 · 好友约局
                </span>
              </button>

              {/* Sleek Translucent Secondary Action Pills (open compact scroll popover on demand) */}
              <div style={{ display: 'flex', justifyContent: 'center', gap: 7, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setLocalError(null);
                    if (ensureAgreed()) setAuthDialog('login');
                  }}
                  className="game-hud-plaque tactile-pill"
                  style={{
                    padding: '6px 13px',
                    fontSize: 11.5,
                    fontWeight: 800,
                    color: '#fef08a',
                    borderRadius: 999,
                  }}
                >
                  账号密码登录
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setLocalError(null);
                    if (ensureAgreed()) setAuthDialog('register');
                  }}
                  className="game-hud-plaque tactile-pill"
                  style={{
                    padding: '6px 13px',
                    fontSize: 11.5,
                    fontWeight: 800,
                    color: '#f5deb3',
                    borderRadius: 999,
                  }}
                >
                  注册账号
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setAuthDialog('server');
                  }}
                  className="game-hud-plaque tactile-pill"
                  style={{
                    padding: '6px 11px',
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: '#d7c094',
                    borderRadius: 999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <SettingsIcon size={12} /> 服务器
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onEnterOfflineLobby(offlineNickname);
                }}
                className="game-plaque-btn animate-pulse-gold"
                style={{
                  position: 'relative',
                  height: vp.isUltraShort ? 46 : 54,
                  background: 'linear-gradient(180deg, #22a86e 0%, #116c44 54%, #063d28 100%)',
                  border: '1.5px solid #d4b86a',
                  boxShadow:
                    '0 5px 0 #032216, 0 12px 28px rgba(0,0,0,0.68), inset 0 1.5px 0 rgba(209,250,229,0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <BronzeCornerClasps color="#fef08a" />
                <span
                  style={{
                    fontFamily: 'var(--font-serif)',
                    fontSize: vp.isUltraShort ? 18 : 21,
                    fontWeight: 900,
                    letterSpacing: 3,
                    color: '#fffef5',
                    textShadow: '0 2px 4px rgba(0,0,0,0.5)',
                  }}
                >
                  进入单机大厅
                </span>
                <span style={{ fontSize: 10, fontWeight: 700, color: '#d1fae5', marginTop: -1 }}>
                  100% 离线语音民乐 · 三档 AI 随心畅玩
                </span>
              </button>

              <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                {hasSavedOfflineMatch && onResumeOfflineMatch && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      onResumeOfflineMatch();
                    }}
                    className="btn-gold"
                    style={{ padding: '6px 16px', fontSize: 12 }}
                  >
                    继续上次单机对局
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setAuthDialog('offlineNick');
                  }}
                  className="game-hud-plaque"
                  style={{
                    padding: '6px 14px',
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: '#d1fae5',
                    borderRadius: 999,
                  }}
                >
                  单机昵称：{offlineNickname}
                </button>
              </div>
            </>
          )}

          {/* Error Toast + 1-Tap Offline Fallback */}
          {entryMode === 'online' && (localError || error) && (
            <div
              role="alert"
              style={{
                fontSize: 11.5,
                color: '#fecaca',
                background: 'rgba(127, 20, 20, 0.88)',
                border: '1px solid rgba(248, 113, 113, 0.72)',
                borderRadius: 10,
                padding: '6px 10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                boxShadow: '0 6px 16px rgba(0,0,0,0.55)',
              }}
            >
              <span>{localError || error}</span>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onEnterOfflineLobby(offlineNickname);
                }}
                className="btn-jade"
                style={{ padding: '3px 10px', fontSize: 11, flexShrink: 0 }}
              >
                一键转单机
              </button>
            </div>
          )}

          {entryMode === 'online' && (
            <div style={{
              display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center',
              gap: 4, background: 'rgba(30, 12, 6, 0.9)', borderRadius: 12,
              border: '1px solid rgba(242, 196, 86, 0.46)',
            }}>
              <label
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 42,
                  padding: '0 4px', cursor: 'pointer', fontSize: 13, color: '#fff4d6',
                }}
              >
                <input
                  type="checkbox"
                  checked={agreed}
                  aria-label="我同意用户服务说明和隐私说明"
                  onChange={(event) => {
                    setAgreed(event.target.checked);
                    setLocalError(null);
                    soundEngine.playClick();
                  }}
                  style={{ width: 20, height: 20, margin: 0, accentColor: '#facc55', cursor: 'pointer' }}
                />
                我同意
              </label>
              {notices.map((item) => item.url ? (
                <a key={item.title} href={item.url} target="_blank" rel="noopener noreferrer" style={noticeLinkStyle}>
                  {item.title}
                </a>
              ) : (
                <button
                  key={item.title}
                  type="button"
                  aria-haspopup="dialog"
                  style={noticeLinkStyle}
                  onClick={(event) => {
                    noticeTrigger.current = event.currentTarget;
                    setNotice(item);
                  }}
                >
                  {item.title}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Healthy Gaming Compliance Footer */}
      <div
        style={{
          position: 'relative',
          zIndex: 4,
          textAlign: 'center',
          fontSize: 10,
          color: 'rgba(240, 224, 190, 0.82)',
          textShadow: '0 1px 4px rgba(0,0,0,0.95)',
          lineHeight: 1.35,
          flexShrink: 0,
        }}
      >
        抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。适度游戏益脑，沉迷游戏伤身。本游戏严禁任何形式赌博，虚拟金币与元宝不可兑换现金。
      </div>

      {notice && (
        <ModalShell
          title={notice.title}
          width={480}
          onClose={closeNotice}
          footer={
            <button type="button" autoFocus className="btn-gold" onClick={closeNotice} style={{ minHeight: 40, width: '100%', fontSize: 14 }}>
              返回登录页
            </button>
          }
        >
          {notice.sections.map(([heading, text]) => (
            <section key={heading} style={{ marginBottom: 12, fontSize: 14, lineHeight: 1.7, color: '#fff4da' }}>
              <strong style={{ color: '#ffe28c' }}>{heading}</strong>
              <p style={{ margin: '3px 0 0' }}>{text}</p>
            </section>
          ))}
        </ModalShell>
      )}

      {/* Unified Native Chinese Scroll Plaque ModalShell for Account Login / Register / Server / Nickname */}
      {authDialog && (
        <ModalShell
          title={
            authDialog === 'login'
              ? '账号密码登录'
              : authDialog === 'register'
                ? '注册新牌友账号'
                : authDialog === 'server'
                  ? '联机服务器地址'
                  : '修改单机昵称'
          }
          onClose={() => setAuthDialog(null)}
          width={390}
        >
          {authDialog === 'server' ? (
            <ServerConfigControl embedded />
          ) : authDialog === 'offlineNick' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                type="text"
                value={offlineNickname}
                maxLength={14}
                onChange={(e) => setOfflineNickname(e.target.value)}
                placeholder="输入您的本地昵称"
                aria-label="单机昵称"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleOfflineNicknameSubmit();
                  }
                }}
                style={{
                  height: 36,
                  borderRadius: 9,
                  border: '1px solid rgba(236,190,82,0.52)',
                  background: 'rgba(0,0,0,0.45)',
                  color: '#fff8ea',
                  padding: '0 12px',
                  fontSize: 13,
                }}
              />
              <button
                type="button"
                onClick={() => {
                  handleOfflineNicknameSubmit();
                }}
                className="btn-jade"
                style={{ height: 38, fontSize: 13.5 }}
              >
                保存昵称
              </button>
            </div>
          ) : (
            <form onSubmit={handleAccountSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input
                type="text"
                placeholder="请输入账号 (4~20位字母或数字)"
                aria-label="账号"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                style={{
                  height: 36,
                  borderRadius: 9,
                  border: '1px solid rgba(230,182,71,0.48)',
                  background: 'rgba(0,0,0,0.45)',
                  color: '#fff8ea',
                  padding: '0 12px',
                  fontSize: 13,
                }}
              />
              {authDialog === 'register' && (
                <input
                  type="text"
                  placeholder="游戏昵称 (如：攸县牌圣)"
                  aria-label="注册昵称"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  style={{
                    height: 36,
                    borderRadius: 9,
                    border: '1px solid rgba(230,182,71,0.48)',
                    background: 'rgba(0,0,0,0.45)',
                    color: '#fff8ea',
                    padding: '0 12px',
                    fontSize: 13,
                  }}
                />
              )}
              <input
                type="password"
                placeholder="请输入密码 (至少6位)"
                aria-label="密码"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={authDialog === 'login' ? 'current-password' : 'new-password'}
                style={{
                  height: 36,
                  borderRadius: 9,
                  border: '1px solid rgba(230,182,71,0.48)',
                  background: 'rgba(0,0,0,0.45)',
                  color: '#fff8ea',
                  padding: '0 12px',
                  fontSize: 13,
                }}
              />
              {(localError || error) && (
                <div style={{ fontSize: 11.5, color: '#fca5a5' }}>{localError || error}</div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="btn-gold"
                style={{ height: 40, fontSize: 14, marginTop: 2 }}
              >
                {loading ? '请稍候...' : authDialog === 'login' ? '立即登录' : '注册并进入'}
              </button>
            </form>
          )}
        </ModalShell>
      )}
    </div>
  );
};
