import React, { useEffect, useState } from 'react';
import { GOLD_TIER_CONFIGS, type GoldTier, type SeatIndex } from '@youxian/shared';
import {
  AI_DIFFICULTY_META,
  DEFAULT_ROOM_CONFIG,
  type AiDifficultyVM,
  type RoomConfigVM,
} from '../types/viewModel';
import { AudioSettings, soundEngine } from '../utils/audio';
import {
  AI_SPEED_PRESETS,
  CARD_BACKS,
  computeStepDelayMs,
  CUSTOM_BASE_SCORES,
  TABLE_THEMES,
  useThemePrefs,
} from '../utils/themePrefs';
import { useViewport } from '../utils/fullscreen';
import { APP_VERSION, APP_VERSION_CODE, type UpdateCheckResult } from '../services/updater';
import { formatAssetAmount } from './CurrencyUI';
import { TileSVG } from './TileSVG';
import { ServerConfigControl } from './ServerConfigControl';
import {
  BronzeCornerClasps,
  MusicIcon,
  PaletteIcon,
  SoundIcon,
  VoiceIcon,
} from './GuofengIcons';

export const RuyiCloudEndSVG: React.FC<{ flip?: boolean }> = ({ flip = false }) => (
  <svg
    aria-hidden="true"
    width="18"
    height="12"
    viewBox="0 0 18 12"
    fill="none"
    style={{
      flexShrink: 0,
      transform: flip ? 'scaleX(-1)' : undefined,
      opacity: 0.9,
    }}
  >
    <path
      d="M17 6 H7.5 C5.8 6 5.2 4.2 6.4 3 C7.6 1.8 9.6 2.8 9.2 4.4 M14 6 C11 6 9.5 8.8 7 8.8 C4.5 8.8 3.2 7.2 3.2 5.6 C3.2 3.6 5.2 2 7.5 2"
      stroke="#fde047"
      strokeWidth="1.35"
      strokeLinecap="round"
    />
    <circle cx="2" cy="6" r="1.4" fill="#fef08a" />
  </svg>
);

/* ===== Reusable Native Mobile Game Chinese Scroll Plaque Modal Shell ===== */
export const ModalShell: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  hideClose?: boolean;
  width?: number;
  ornament?: 'imperial';
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, subtitle, onClose, hideClose = false, width = 560, ornament, footer, children }) => {
  const vp = useViewport();
  const isShort = vp.height <= 430;
  const isNarrowW = vp.width <= 430;

  useEffect(() => {
    if (hideClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hideClose, onClose]);

  return (
    <div
      className="modal-backdrop"
      onClick={hideClose ? undefined : onClose}
      style={{ padding: isShort ? '14px 10px 8px' : 12 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="wood-panel animate-pop"
        style={{
          position: 'relative',
          width: `min(${width}px, 92vw)`,
          maxHeight: isShort ? 'calc(100dvh - 24px)' : '88dvh',
          marginTop: isShort ? 8 : ornament === 'imperial' ? 20 : 12,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'visible',
          border: '2px solid rgba(245, 203, 92, 0.8)',
          boxShadow:
            '0 22px 54px rgba(0, 0, 0, 0.86), 0 0 0 1px #0b0402, 0 0 0 3.5px rgba(48, 18, 9, 0.92), inset 0 1.5px 0 rgba(255, 248, 214, 0.5)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 4 Equal-Aspect Gilded Key-Fret Corner Clasps */}
        <BronzeCornerClasps color="#f5cb5c" size={18} inset={5} opacity={0.76} />

        {/* Optional Imperial Auspicious Cloud Crest atop Flagship Commercial Modals (auto-hidden on short screens to keep 0 top clip) */}
        {ornament === 'imperial' && !isShort && (
          <img
            src="./art/ui_climax_cloud_crest.webp"
            alt=""
            aria-hidden="true"
            draggable={false}
            style={{
              position: 'absolute',
              top: -42,
              left: '50%',
              transform: 'translateX(-50%)',
              height: 30,
              width: 'auto',
              pointerEvents: 'none',
              zIndex: 4,
              filter: 'drop-shadow(0 3px 8px rgba(0, 0, 0, 0.7))',
            }}
          />
        )}

        {/* Protruding Sculpted Gilded Top Title Plaque with Twin 6px Bronze Studs & Ruyi Cloud End Trims */}
        <div
          style={{
            position: 'relative',
            alignSelf: 'center',
            marginTop: isShort ? -16 : -20,
            marginBottom: subtitle ? 1 : 2,
            padding: isNarrowW ? '4px 12px' : isShort ? '3px 18px' : '5px 24px',
            maxWidth: isNarrowW ? 'calc(100% - 76px)' : 'calc(100% - 84px)',
            borderRadius: 999,
            background: 'linear-gradient(180deg, #b81d18 0%, #7f1010 60%, #4d0808 100%)',
            border: '2px solid #fde047',
            boxShadow:
              '0 4px 0 #380505, 0 8px 18px rgba(0,0,0,0.68), inset 0 1px 2px rgba(255,248,210,0.58)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: isNarrowW ? 5 : 8,
            flexShrink: 0,
            zIndex: 5,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'radial-gradient(circle at 35% 30%, #fffbeb, #eab949 58%, #78350f)',
              boxShadow: '0 1px 2px rgba(0,0,0,0.75)',
              flexShrink: 0,
            }}
          />
          {!isNarrowW && <RuyiCloudEndSVG />}
          <div
            className="gold-text"
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: isNarrowW ? 14 : isShort ? 16 : 19,
              fontWeight: 900,
              letterSpacing: isNarrowW ? 0.8 : 2.2,
              lineHeight: 1.15,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              minWidth: 0,
            }}
          >
            {title}
          </div>
          {!isNarrowW && <RuyiCloudEndSVG flip />}
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'radial-gradient(circle at 35% 30%, #fffbeb, #eab949 58%, #78350f)',
              boxShadow: '0 1px 2px rgba(0,0,0,0.75)',
              flexShrink: 0,
            }}
          />
        </div>

        {subtitle && (
          <div
            style={{
              textAlign: 'center',
              fontSize: isShort ? 10 : 11,
              color: '#e6cfa0',
              paddingBottom: isShort ? 3 : 6,
              borderBottom: '1px solid rgba(245, 203, 92, 0.24)',
              margin: '0 16px',
              flexShrink: 0,
            }}
          >
            {subtitle}
          </div>
        )}

        {/* Protruding Circular 3D Cinnabar Close Orb */}
        {!hideClose && (
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onClose();
            }}
            aria-label="关闭"
            className="btn-red"
            style={{
              position: 'absolute',
              top: -11,
              right: -11,
              zIndex: 6,
              width: isShort ? 32 : 34,
              height: isShort ? 32 : 34,
              borderRadius: '50%',
              fontSize: isShort ? 13 : 15,
              fontWeight: 900,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 3px 0 #4a0707, 0 6px 14px rgba(0,0,0,0.68)',
            }}
          >
            ✕
          </button>
        )}

        {/* Scrollable Body with Subtle Bottom Fade Cue */}
        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div
            style={{
              padding: isShort ? '8px 14px 12px' : '12px 16px 14px',
              overflowY: 'auto',
              flex: 1,
              minHeight: 0,
            }}
          >
            {children}
          </div>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 6,
              right: 6,
              bottom: 0,
              height: 16,
              pointerEvents: 'none',
              background: 'linear-gradient(180deg, rgba(26, 10, 6, 0) 0%, rgba(26, 10, 6, 0.72) 100%)',
              borderRadius: footer ? 0 : '0 0 12px 12px',
            }}
          />
        </div>

        {/* Sticky Non-Scrolling Footer Action Bar (never cropped on short screens!) */}
        {footer && (
          <div
            style={{
              flexShrink: 0,
              padding: isShort ? '6px 14px 8px' : '9px 16px 12px',
              borderTop: '1px solid rgba(245, 203, 92, 0.3)',
              background: 'linear-gradient(180deg, rgba(36, 14, 7, 0.92), rgba(20, 8, 4, 0.98))',
              borderRadius: '0 0 14px 14px',
              position: 'relative',
              zIndex: 5,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/* ===== Create Room Modal (Full Youxian Penghu Rules) ===== */
export const CreateRoomModal: React.FC<{
  initial?: RoomConfigVM;
  onClose: () => void;
  onCreate: (cfg: RoomConfigVM) => void;
  creating?: boolean;
}> = ({ initial = DEFAULT_ROOM_CONFIG, onClose, onCreate, creating = false }) => {
  const [themePrefs, setThemePrefs] = useThemePrefs();
  const [cfg, setCfg] = useState<RoomConfigVM>({
    ...initial,
    baseScore: initial === DEFAULT_ROOM_CONFIG ? themePrefs.customBaseScore : (initial.baseScore || themePrefs.customBaseScore),
    aiActionDelayMs: initial.aiActionDelayMs ?? themePrefs.aiThinkDelayMs,
  });
  const vp = useViewport();
  const isCompactH = vp.height <= 430;
  const isPortrait = vp.isNarrowPortrait;

  const OptionBtn: React.FC<{ active: boolean; label: string; onClick: () => void }> = ({
    active,
    label,
    onClick,
  }) => (
    <button
      type="button"
      onClick={() => {
        soundEngine.playClick();
        onClick();
      }}
      style={{
        padding: isCompactH ? '2.5px 8px' : '6px 11px',
        minHeight: isCompactH ? 25 : 29,
        borderRadius: 8,
        fontSize: isCompactH ? 11 : 12,
        fontWeight: 700,
        border: active ? '1.5px solid #ffe48a' : '1px solid rgba(230,182,71,0.35)',
        background: active
          ? 'linear-gradient(180deg, #f3c85c, #ba7f19)'
          : 'rgba(18, 6, 4, 0.54)',
        boxShadow: active ? undefined : 'inset 0 1px 0 rgba(255, 232, 178, 0.08)',
        color: active ? '#2b1005' : '#f0dec0',
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </button>
  );

  const TogglePill: React.FC<{ checked: boolean; label: string; desc?: string; onToggle: () => void }> = ({
    checked,
    label,
    desc,
    onToggle,
  }) => (
    <button
      type="button"
      onClick={() => {
        soundEngine.playClick();
        onToggle();
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 5,
        padding: isCompactH ? '3px 6px' : '5px 8px',
        minHeight: isCompactH ? 26 : 30,
        borderRadius: 8,
        border: checked ? '1px solid #f5cb5c' : '1px solid rgba(230,182,71,0.28)',
        background: checked
          ? 'linear-gradient(180deg, rgba(164, 96, 18, 0.36), rgba(74, 34, 8, 0.44))'
          : 'rgba(18, 6, 4, 0.54)',
        boxShadow: checked ? undefined : 'inset 0 1px 0 rgba(255, 232, 178, 0.08)',
        textAlign: 'left',
        minWidth: 0,
      }}
    >
      <span
        style={{
          width: 14,
          height: 14,
          borderRadius: 4,
          flexShrink: 0,
          background: checked
            ? 'linear-gradient(180deg, #fde047, #ca8a04)'
            : 'rgba(255,255,255,0.12)',
          border: checked ? '1px solid #fff7cc' : '1px solid rgba(236,190,82,0.4)',
          color: '#3b1106',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 10,
          fontWeight: 900,
          boxShadow: checked ? '0 0 6px rgba(250,204,21,0.4)' : 'none',
        }}
      >
        {checked ? '✓' : ''}
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: isCompactH ? 11 : 11.5, fontWeight: 700, color: '#fff6df', whiteSpace: 'nowrap' }}>{label}</div>
        {desc && !isCompactH && (
          <div style={{ fontSize: 9.5, color: '#cbb78e', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {desc}
          </div>
        )}
      </div>
    </button>
  );

  return (
    <ModalShell
      title="创建攸县碰胡房间"
      subtitle={isCompactH ? undefined : '正宗湖南攸县四人碰胡 · 自由定制房规'}
      onClose={onClose}
      width={590}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} className="btn-wood" style={{ padding: isCompactH ? '4px 15px' : '7px 18px', fontSize: 12.5 }}>
            取消
          </button>
          <button
            type="button"
            disabled={creating}
            onClick={() => {
              soundEngine.playClick();
              onCreate(cfg);
            }}
            className="btn-gold"
            style={{ padding: isCompactH ? '4px 20px' : '7px 26px', fontSize: 13 }}
          >
            {creating ? '正在创建...' : '立即创建房间'}
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 4 : 8 }}>
        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>局数人数</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: isCompactH ? 5 : 7 }}>
            <OptionBtn active={cfg.rounds === 4} label="4人 · 4局 (快速)" onClick={() => setCfg({ ...cfg, rounds: 4 })} />
            <OptionBtn active={cfg.rounds === 8} label="4人 · 8局 (1元宝)" onClick={() => setCfg({ ...cfg, rounds: 8 })} />
            <OptionBtn active={cfg.rounds === 16} label="4人 · 16局 (2元宝)" onClick={() => setCfg({ ...cfg, rounds: 16 })} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>醒牌玩法</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: isCompactH ? 5 : 7 }}>
            <OptionBtn active={cfg.xingMode === 'fan'} label="翻醒 (下张加番)" onClick={() => setCfg({ ...cfg, xingMode: 'fan' })} />
            <OptionBtn active={cfg.xingMode === 'gen'} label="跟醒 (同张加番)" onClick={() => setCfg({ ...cfg, xingMode: 'gen' })} />
            <OptionBtn active={cfg.xingMode === 'none'} label="无醒" onClick={() => setCfg({ ...cfg, xingMode: 'none' })} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>单局封顶</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: isCompactH ? 5 : 7 }}>
            {[64, 128, 256, 0].map((cap) => (
              <OptionBtn
                key={cap}
                active={cfg.maxCap === cap}
                label={cap === 0 ? '不封顶' : `${cap}分封顶`}
                onClick={() => setCfg({ ...cfg, maxCap: cap })}
              />
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>底分设置</span>
          <div
            style={
              vp.width <= 430
                ? { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }
                : { display: 'flex', flexWrap: 'wrap', gap: isCompactH ? 4 : 6 }
            }
          >
            {CUSTOM_BASE_SCORES.map((bs) => (
              <OptionBtn
                key={bs}
                active={cfg.baseScore === bs}
                label={`${bs}分`}
                onClick={() => {
                  setCfg({ ...cfg, baseScore: bs });
                  setThemePrefs({ customBaseScore: bs });
                }}
              />
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>特色选项</span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isPortrait ? 'repeat(auto-fit, minmax(112px, 1fr))' : 'repeat(3, minmax(0, 1fr))',
              gap: isCompactH ? 4 : 6,
            }}
          >
            <TogglePill
              checked={cfg.zhongZhuang}
              label="中庄 / 连中"
              desc="连庄翻倍"
              onToggle={() => setCfg({ ...cfg, zhongZhuang: !cfg.zhongZhuang, lianZhong: !cfg.zhongZhuang })}
            />
            <TogglePill
              checked={cfg.biHu}
              label="有胡必胡"
              desc="可胡不可过·按序抢胡"
              onToggle={() => setCfg({ ...cfg, biHu: !cfg.biHu })}
            />
            <TogglePill
              checked={cfg.aiFill}
              label="智能AI补位"
              desc="不足4人补齐"
              onToggle={() => setCfg({ ...cfg, aiFill: !cfg.aiFill })}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>AI 速度</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: isCompactH ? 4 : 6 }}>
            {AI_SPEED_PRESETS.map((p) => {
              const curMs = cfg.aiActionDelayMs ?? themePrefs.aiThinkDelayMs;
              return (
                <OptionBtn
                  key={p.ms}
                  active={curMs === p.ms}
                  label={`${p.short} ${p.label}`}
                  onClick={() => {
                    setCfg({ ...cfg, aiActionDelayMs: p.ms });
                    setThemePrefs({ aiThinkDelayMs: p.ms });
                  }}
                />
              );
            })}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>房费支付</span>
          <div style={{ display: 'flex', gap: isCompactH ? 5 : 7 }}>
            <OptionBtn active={cfg.payMode === 'host'} label="房主支付" onClick={() => setCfg({ ...cfg, payMode: 'host' })} />
            <OptionBtn active={cfg.payMode === 'aa'} label="AA均摊" onClick={() => setCfg({ ...cfg, payMode: 'aa' })} />
          </div>
        </div>
      </div>
    </ModalShell>
  );
};

/* ===== Join 6-Digit Room Modal ===== */
export const JoinRoomModal: React.FC<{
  onClose: () => void;
  onJoin: (code: string) => void;
  joining?: boolean;
  error?: string | null;
}> = ({ onClose, onJoin, joining = false, error }) => {
  const [digits, setDigits] = useState('');
  const vp = useViewport();
  const isCompactH = vp.height <= 450;

  const pushDigit = (d: string) => {
    soundEngine.playClick();
    setDigits((prev) => {
      if (prev.length >= 6) return prev;
      const next = prev + d;
      if (next.length === 6) {
        onJoin(next);
      }
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (joining) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        pushDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        soundEngine.playClick();
        setDigits((s) => s.slice(0, -1));
      } else if (e.key === 'Enter' && digits.length === 6) {
        e.preventDefault();
        onJoin(digits);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [joining, digits, onJoin]);

  return (
    <ModalShell title="加入好友房间" subtitle={isCompactH ? undefined : '请输入 6 位数字房间号'} onClose={onClose} width={380}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: isCompactH ? 5 : 11 }}>
        <img
          src="./art/ui_teahouse_jade_plaque.webp"
          alt="茶楼入座玉牌"
          draggable={false}
          style={{
            height: isCompactH ? 36 : 54,
            width: 'auto',
            objectFit: 'contain',
            display: 'block',
            filter: 'drop-shadow(0 4px 10px rgba(0, 0, 0, 0.65))',
          }}
        />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: isCompactH ? 6 : 8, width: '100%' }}>
          {Array.from({ length: 6 }).map((_, idx) => {
            const isFilled = Boolean(digits[idx]);
            const isActiveSlot = idx === digits.length && !joining;
            return (
              <div
                key={idx}
                style={{
                  position: 'relative',
                  height: isCompactH ? 34 : 44,
                  borderRadius: 8,
                  border: isFilled
                    ? '1.5px solid #f5cb5c'
                    : isActiveSlot
                      ? '1.5px solid rgba(253, 224, 71, 0.85)'
                      : '1px solid rgba(230,182,71,0.32)',
                  background: 'rgba(18, 6, 4, 0.68)',
                  boxShadow: isActiveSlot
                    ? 'inset 0 2px 6px rgba(0, 0, 0, 0.75), 0 0 10px rgba(250, 204, 21, 0.28)'
                    : 'inset 0 2px 6px rgba(0, 0, 0, 0.75)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: isCompactH ? 19 : 22,
                  fontWeight: 900,
                  color: '#ffe594',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {digits[idx] || ''}
                {isActiveSlot && (
                  <span
                    className="join-slot-cursor"
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      bottom: isCompactH ? 3 : 5,
                      left: '22%',
                      right: '22%',
                      height: 2.5,
                      borderRadius: 999,
                      background: 'linear-gradient(90deg, transparent, #fde047, transparent)',
                      boxShadow: '0 0 6px rgba(253, 224, 71, 0.85)',
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {error && <div style={{ color: '#fca5a5', fontSize: 11.5 }}>{error}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: isCompactH ? 5 : 8, width: '100%' }}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '清空', '0', '退格'].map((k) => (
            <button
              key={k}
              type="button"
              disabled={joining}
              onClick={() => {
                if (k === '清空') {
                  soundEngine.playClick();
                  setDigits('');
                } else if (k === '退格') {
                  soundEngine.playClick();
                  setDigits((s) => s.slice(0, -1));
                } else {
                  pushDigit(k);
                }
              }}
              className="btn-wood-tile"
              style={{ height: isCompactH ? 31 : 40, fontSize: k.length > 1 ? 12.5 : isCompactH ? 16 : 18 }}
            >
              {k}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={joining || digits.length !== 6}
          onClick={() => onJoin(digits)}
          className="btn-gold"
          style={{ width: '100%', height: isCompactH ? 32 : 38, fontSize: isCompactH ? 13 : 14 }}
        >
          {joining ? '正在加入...' : '确认加入'}
        </button>
      </div>
    </ModalShell>
  );
};

/* ===== Settings Modal (Independent BGM / SFX / Voice + Voice Pack + Server Config) ===== */
export const SettingsModal: React.FC<{
  audio: AudioSettings;
  onUpdateAudio: (patch: Partial<AudioSettings>) => void;
  roomAiSpeedMs?: number;
  isOnlineRoomMember?: boolean;
  onSyncOnlineAiSpeed?: (ms: number) => void;
  onClose: () => void;
  onCheckUpdate?: () => Promise<UpdateCheckResult>;
  hasAppUpdate?: boolean;
  onOpenRealName?: () => void;
  realNameVerified?: boolean;
  onLogout?: () => void;
}> = ({
  audio,
  onUpdateAudio,
  roomAiSpeedMs,
  isOnlineRoomMember = false,
  onSyncOnlineAiSpeed,
  onClose,
  onCheckUpdate,
  hasAppUpdate = false,
  onOpenRealName,
  realNameVerified,
  onLogout,
}) => {
  const packs = soundEngine.getAvailableVoicePacks();
  const hasMale = packs.includes('male');
  const vp = useViewport();
  const isCompactH = vp.height <= 450;
  const [themePrefs, setThemePrefs] = useThemePrefs();
  const [settingsTab, setSettingsTab] = useState<'audio' | 'visual' | 'system'>('audio');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckMsg, setUpdateCheckMsg] = useState<string | null>(null);
  const [speedLockHint, setSpeedLockHint] = useState<string | null>(null);

  const isSpeedLockedByOwner = isOnlineRoomMember && !onSyncOnlineAiSpeed;
  const effectiveAiSpeedMs =
    isOnlineRoomMember && roomAiSpeedMs !== undefined
      ? roomAiSpeedMs
      : themePrefs.aiThinkDelayMs;

  const handleSetAiSpeed = (ms: number) => {
    if (isSpeedLockedByOwner) {
      setSpeedLockHint(`当前房间 AI 速度由房主控制（${(effectiveAiSpeedMs / 1000).toFixed(1)}s）`);
      return;
    }
    setSpeedLockHint(null);
    setThemePrefs({ aiThinkDelayMs: ms });
    onSyncOnlineAiSpeed?.(ms);
  };
  const stepDelayMs = computeStepDelayMs(effectiveAiSpeedMs);

  return (
    <ModalShell
      title="系统与影音设置"
      subtitle={isCompactH ? undefined : '影音播报 · 3D 画面牌桌 · 对局与系统'}
      onClose={onClose}
      width={520}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 5 : 10 }}>
        {/* 3 Guofeng Jade Segmented Tabs (zero thousand-pixel scrolling wall!) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 5,
            padding: isCompactH ? 2 : 3,
            borderRadius: 11,
            background: 'rgba(12, 5, 3, 0.62)',
            border: '1px solid rgba(236, 190, 82, 0.34)',
          }}
        >
          {(
            [
              ['audio', '影音播报'],
              ['visual', '画面与牌桌'],
              ['system', '对局与系统'],
            ] as const
          ).map(([id, label]) => {
            const active = settingsTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setSettingsTab(id);
                }}
                style={{
                  padding: isCompactH ? '4px 6px' : '6px 6px',
                  minHeight: 28,
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: 800,
                  border: active ? '1px solid #fef08a' : '1px solid transparent',
                  background: active
                    ? 'linear-gradient(180deg, #fae298, #c28316)'
                    : 'transparent',
                  color: active ? '#2b1004' : '#e6d3ad',
                  boxShadow: active ? '0 2px 6px rgba(0,0,0,0.45)' : 'none',
                  position: 'relative',
                }}
              >
                {label}
                {id === 'system' && hasAppUpdate && (
                  <span
                    style={{
                      display: 'inline-block',
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      background: '#ef4444',
                      marginLeft: 4,
                      verticalAlign: 'middle',
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Tab 1: 影音播报 */}
        {settingsTab === 'audio' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 4 : 9 }}>
            {/* Master Mute */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'rgba(18, 6, 4, 0.54)',
                border: '1px solid rgba(230,182,71,0.24)',
                borderRadius: 10,
                padding: isCompactH ? '4px 9px' : '7px 10px',
              }}
            >
              <span style={{ fontSize: isCompactH ? 12 : 12.5, fontWeight: 700 }}>总静音开关</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn-wood"
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '4px 10px', minHeight: 28, fontSize: 11 }}
                  onClick={() => soundEngine.playAction('hu')}
                >
                  试听胡牌音效
                </button>
                <button
                  type="button"
                  className={audio.muted ? 'btn-red' : 'btn-jade'}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '4px 13px', minHeight: 28, fontSize: 11 }}
                  onClick={() => onUpdateAudio({ muted: !audio.muted })}
                >
                  {audio.muted ? '已静音' : '已开启'}
                </button>
              </div>
            </div>

            {/* BGM Toggle + Custom Gilded Slider */}
            <div
              style={{
                background: 'rgba(18, 6, 4, 0.54)',
                border: '1px solid rgba(230,182,71,0.24)',
                borderRadius: 10,
                padding: isCompactH ? '4px 9px' : '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: isCompactH ? 3 : 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: isCompactH ? 12 : 12.5, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <MusicIcon size={13} /> 国风背景音乐 (BGM)
                </span>
                <button
                  type="button"
                  className={audio.bgmEnabled && !audio.muted ? 'btn-jade' : 'btn-wood'}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '4px 13px', minHeight: 28, fontSize: 11 }}
                  onClick={() => onUpdateAudio({ bgmEnabled: !audio.bgmEnabled, muted: false })}
                >
                  {audio.bgmEnabled && !audio.muted ? '开启' : '关闭'}
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: '#d7c094' }}>
                <span>音量</span>
                <input
                  type="range"
                  className="xiang-range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audio.bgmVolume}
                  onChange={(e) =>
                    onUpdateAudio({ bgmVolume: Number(e.target.value), bgmEnabled: true, muted: false })
                  }
                  style={{ flex: 1 }}
                />
                <span style={{ width: 34, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {Math.round(audio.bgmVolume * 100)}%
                </span>
              </div>
            </div>

            {/* SFX Toggle + Custom Gilded Slider */}
            <div
              style={{
                background: 'rgba(18, 6, 4, 0.54)',
                border: '1px solid rgba(230,182,71,0.24)',
                borderRadius: 10,
                padding: isCompactH ? '4px 9px' : '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: isCompactH ? 3 : 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: isCompactH ? 12 : 12.5, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <SoundIcon size={13} /> 牌桌落牌音效
                </span>
                <button
                  type="button"
                  className={audio.sfxEnabled && !audio.muted ? 'btn-jade' : 'btn-wood'}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '4px 13px', minHeight: 28, fontSize: 11 }}
                  onClick={() => onUpdateAudio({ sfxEnabled: !audio.sfxEnabled, muted: false })}
                >
                  {audio.sfxEnabled && !audio.muted ? '开启' : '关闭'}
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: '#d7c094' }}>
                <span>音量</span>
                <input
                  type="range"
                  className="xiang-range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audio.sfxVolume}
                  onChange={(e) =>
                    onUpdateAudio({ sfxVolume: Number(e.target.value), sfxEnabled: true, muted: false })
                  }
                  onMouseUp={() => soundEngine.playTileClack()}
                  style={{ flex: 1 }}
                />
                <span style={{ width: 34, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {Math.round(audio.sfxVolume * 100)}%
                </span>
              </div>
            </div>

            {/* Voice Toggle + Pack Selector */}
            <div
              style={{
                background: 'rgba(18, 6, 4, 0.54)',
                border: '1px solid rgba(230,182,71,0.24)',
                borderRadius: 10,
                padding: isCompactH ? '4px 9px' : '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: isCompactH ? 4 : 7,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: isCompactH ? 12 : 12.5, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <VoiceIcon size={13} /> 出牌与吃碰胡语音
                </span>
                <button
                  type="button"
                  className={audio.voiceEnabled && !audio.muted ? 'btn-jade' : 'btn-wood'}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '4px 13px', minHeight: 28, fontSize: 11 }}
                  onClick={() => onUpdateAudio({ voiceEnabled: !audio.voiceEnabled, muted: false })}
                >
                  {audio.voiceEnabled && !audio.muted ? '开启' : '关闭'}
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className={audio.voicePack === 'female' ? 'btn-gold' : 'btn-wood'}
                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '4px 11px', minHeight: 28, fontSize: 11 }}
                    onClick={() => {
                      onUpdateAudio({ voicePack: 'female', voiceEnabled: true, muted: false });
                      setTimeout(() => soundEngine.playTileVoice(7, true), 30);
                    }}
                  >
                    女声播报
                  </button>
                  {hasMale && (
                    <button
                      type="button"
                      className={audio.voicePack === 'male' ? 'btn-gold' : 'btn-wood'}
                      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '4px 11px', minHeight: 28, fontSize: 11 }}
                      onClick={() => {
                        onUpdateAudio({ voicePack: 'male', voiceEnabled: true, muted: false });
                        setTimeout(() => soundEngine.playTileVoice(7, true), 30);
                      }}
                    >
                      男声播报
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="btn-wood"
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '4px 10px', minHeight: 28, fontSize: 11 }}
                  onClick={() => soundEngine.playTileVoice(2, false)}
                >
                  试听「小二」
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: 画面与牌桌 */}
        {settingsTab === 'visual' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 5 : 8 }}>
            {/* Table Skins & Card Backs with Real Artwork Thumbnails */}
            <div
              style={{
                background: 'rgba(18, 6, 4, 0.54)',
                border: '1px solid rgba(230,182,71,0.24)',
                boxShadow: 'inset 0 1px 0 rgba(255, 232, 178, 0.08)',
                borderRadius: 10,
                padding: isCompactH ? '5px 8px' : '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: isCompactH ? 4 : 7,
              }}
            >
              <div style={{ fontSize: isCompactH ? 11 : 12, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <PaletteIcon size={13} /> 牌桌皮肤与字牌牌背
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: isCompactH ? 5 : 6 }}>
                {TABLE_THEMES.map((t) => {
                  const active = themePrefs.tableTheme === t.id;
                  const thumb =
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
                        gap: 6,
                        padding: isCompactH ? '3px 6px' : '4px 7px',
                        borderRadius: 8,
                        fontSize: 11,
                        fontWeight: 700,
                        border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.28)',
                        background: active ? 'rgba(180,115,22,0.34)' : 'rgba(18, 6, 4, 0.58)',
                        color: '#fff6df',
                      }}
                    >
                      <img
                        src={thumb}
                        alt={t.name}
                        draggable={false}
                        style={{ width: 26, height: 16, borderRadius: 4, objectFit: 'cover', border: '1px solid rgba(245,203,92,0.6)', flexShrink: 0 }}
                      />
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</span>
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: isCompactH ? 5 : 6 }}>
                {CARD_BACKS.map((b) => {
                  const active = themePrefs.cardBack === b.id;
                  const backThumb = b.id === 'celadon' ? './art/card_back_celadon.webp' : './art/card_back_brocade.webp';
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
                        gap: 7,
                        padding: isCompactH ? '2.5px 7px' : '4px 8px',
                        borderRadius: 8,
                        fontSize: 11,
                        fontWeight: 700,
                        border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.28)',
                        background: active ? 'rgba(180,115,22,0.34)' : 'rgba(18, 6, 4, 0.58)',
                        color: '#fff6df',
                      }}
                    >
                      <img
                        src={backThumb}
                        alt={b.name}
                        draggable={false}
                        style={{ width: 13, height: isCompactH ? 20 : 26, borderRadius: 3, objectFit: 'cover', border: '1px solid #f5cb5c', flexShrink: 0 }}
                      />
                      <span>{b.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3D Engine & Camera & Quality Tier */}
            <div
              style={{
                background: 'rgba(18, 6, 4, 0.54)',
                border: '1px solid rgba(230,182,71,0.24)',
                boxShadow: 'inset 0 1px 0 rgba(255, 232, 178, 0.08)',
                borderRadius: 10,
                padding: isCompactH ? '5px 8px' : '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: isCompactH ? 4 : 7,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4' }}>牌桌渲染引擎</span>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    type="button"
                    className={themePrefs.renderMode === '3d' ? 'btn-gold' : 'btn-wood'}
                    style={{ padding: '4px 11px', fontSize: 11 }}
                    onClick={() => {
                      soundEngine.playClick();
                      setThemePrefs({ renderMode: '3d' });
                    }}
                  >
                    真 3D 牌桌
                  </button>
                  <button
                    type="button"
                    className={themePrefs.renderMode === '2d' ? 'btn-gold' : 'btn-wood'}
                    style={{ padding: '4px 11px', fontSize: 11 }}
                    onClick={() => {
                      soundEngine.playClick();
                      setThemePrefs({ renderMode: '2d' });
                    }}
                  >
                    2D 经典手绘
                  </button>
                </div>
              </div>

              {themePrefs.renderMode === '3d' && (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 5, borderTop: '1px solid rgba(230,182,71,0.16)' }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4' }}>3D 镜头视角</span>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        type="button"
                        className={themePrefs.cameraPreset === 'classic3d' ? 'btn-gold' : 'btn-wood'}
                        style={{ padding: '3px 11px', fontSize: 11 }}
                        onClick={() => {
                          soundEngine.playClick();
                          setThemePrefs({ cameraPreset: 'classic3d' });
                        }}
                      >
                        经典 3D
                      </button>
                      <button
                        type="button"
                        className={themePrefs.cameraPreset === 'top3d' ? 'btn-gold' : 'btn-wood'}
                        style={{ padding: '3px 11px', fontSize: 11 }}
                        onClick={() => {
                          soundEngine.playClick();
                          setThemePrefs({ cameraPreset: 'top3d' });
                        }}
                      >
                        高俯视 3D
                      </button>
                    </div>
                  </div>

                  {/* 4-Tier 3D PBR / Auto-LOD Quality */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 5, borderTop: '1px solid rgba(230,182,71,0.16)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4' }}>3D 画质与 PBR 材质</span>
                      <span style={{ fontSize: 10, color: '#cbb78e' }}>和田玉清漆 · 智能帧率</span>
                    </div>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(4, 1fr)',
                        gap: 4,
                        padding: 3,
                        borderRadius: 10,
                        background: 'rgba(12, 5, 3, 0.62)',
                        border: '1px solid rgba(236,190,82,0.28)',
                      }}
                    >
                      {(
                        [
                          ['auto', '自动优化'],
                          ['high', '极高 PBR'],
                          ['medium', '均衡'],
                          ['low', '流畅省电'],
                        ] as const
                      ).map(([tier, label]) => {
                        const active = themePrefs.qualityTier === tier;
                        return (
                          <button
                            key={tier}
                            type="button"
                            onClick={() => {
                              soundEngine.playClick();
                              setThemePrefs({ qualityTier: tier });
                            }}
                            style={{
                              padding: '4px 4px',
                              borderRadius: 7,
                              fontSize: 10.5,
                              fontWeight: 800,
                              border: active ? '1px solid #fef08a' : '1px solid transparent',
                              background: active ? 'linear-gradient(180deg, #fae298, #c28316)' : 'transparent',
                              color: active ? '#2b1004' : '#e6d3ad',
                            }}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5, paddingTop: 5, borderTop: '1px solid rgba(230,182,71,0.16)' }}>
                    <button
                      type="button"
                      className={themePrefs.hand3DEnabled ? 'btn-jade' : 'btn-wood'}
                      style={{ padding: '4px 6px', fontSize: 10.5 }}
                      onClick={() => {
                        soundEngine.playClick();
                        setThemePrefs({ hand3DEnabled: !themePrefs.hand3DEnabled });
                      }}
                    >
                      {themePrefs.hand3DEnabled ? '✓ 3D手牌' : '2D手牌'}
                    </button>
                    <button
                      type="button"
                      className={themePrefs.lobby3DEnabled ? 'btn-jade' : 'btn-wood'}
                      style={{ padding: '4px 6px', fontSize: 10.5 }}
                      onClick={() => {
                        soundEngine.playClick();
                        setThemePrefs({ lobby3DEnabled: !themePrefs.lobby3DEnabled });
                      }}
                    >
                      {themePrefs.lobby3DEnabled ? '✓ 3D茶楼' : '2D大厅'}
                    </button>
                    <button
                      type="button"
                      className={themePrefs.reducedMotion ? 'btn-gold' : 'btn-wood'}
                      style={{ padding: '4px 6px', fontSize: 10.5 }}
                      onClick={() => {
                        soundEngine.playClick();
                        setThemePrefs({ reducedMotion: !themePrefs.reducedMotion });
                      }}
                    >
                      {themePrefs.reducedMotion ? '✓ 省电动效' : '完整动效'}
                    </button>
                  </div>
                </>
              )}

              {themePrefs.renderMode === '2d' && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 5, borderTop: '1px solid rgba(230,182,71,0.16)' }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4' }}>精简动效（低配省电）</span>
                  <button
                    type="button"
                    className={themePrefs.reducedMotion ? 'btn-gold' : 'btn-wood'}
                    style={{ padding: '4px 12px', fontSize: 11 }}
                    onClick={() => {
                      soundEngine.playClick();
                      setThemePrefs({ reducedMotion: !themePrefs.reducedMotion });
                    }}
                  >
                    {themePrefs.reducedMotion ? '已开启精简' : '完整动效'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: 对局与系统 */}
        {settingsTab === 'system' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 4 : 9 }}>
            {/* Configurable AI Thinking Speed Card (Live Effective + Persisted) */}
            <div
              style={{
                background: 'rgba(18, 6, 4, 0.58)',
                border: '1px solid rgba(230, 182, 71, 0.34)',
                boxShadow: 'inset 0 1px 0 rgba(255, 232, 178, 0.1)',
                borderRadius: 10,
                padding: isCompactH ? '4px 8px' : '9px 11px',
                display: 'flex',
                flexDirection: 'column',
                gap: isCompactH ? 3 : 7,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: isCompactH ? 11.5 : 12.5, fontWeight: 800, color: '#ffe594' }}>AI 思考速度</span>
                  {onSyncOnlineAiSpeed && (
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 800,
                        color: '#6ee7b7',
                        background: 'rgba(6, 78, 59, 0.62)',
                        border: '1px solid rgba(110, 231, 183, 0.45)',
                        borderRadius: 999,
                        padding: '0 6px',
                        lineHeight: '15px',
                      }}
                    >
                      房主实时同步
                    </span>
                  )}
                  {isSpeedLockedByOwner && (
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 800,
                        color: '#fde68a',
                        background: 'rgba(146, 64, 14, 0.56)',
                        border: '1px solid rgba(253, 224, 71, 0.45)',
                        borderRadius: 999,
                        padding: '0 6px',
                        lineHeight: '15px',
                      }}
                    >
                      房主控制
                    </span>
                  )}
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 10, color: '#cbb78e', fontVariantNumeric: 'tabular-nums' }}>
                    翻牌节奏 {(stepDelayMs / 1000).toFixed(1)}s
                  </span>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 900,
                      color: '#2b1004',
                      background: 'linear-gradient(180deg, #fef08a, #d97706)',
                      borderRadius: 999,
                      padding: '1px 9px',
                      fontVariantNumeric: 'tabular-nums',
                      boxShadow: '0 1px 4px rgba(0,0,0,0.45)',
                    }}
                  >
                    {(effectiveAiSpeedMs / 1000).toFixed(1)} 秒
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 5 }}>
                {AI_SPEED_PRESETS.map((p) => {
                  const active = effectiveAiSpeedMs === p.ms;
                  return (
                    <button
                      key={p.ms}
                      type="button"
                      aria-disabled={isSpeedLockedByOwner}
                      onClick={() => {
                        soundEngine.playClick();
                        handleSetAiSpeed(p.ms);
                      }}
                      style={{
                        padding: isCompactH ? '4px 3px' : '5px 4px',
                        minHeight: 28,
                        borderRadius: 8,
                        fontSize: isCompactH ? 10.5 : 11,
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                        opacity: isSpeedLockedByOwner && !active ? 0.55 : 1,
                        border: active ? '1.5px solid #fef08a' : '1px solid rgba(230, 182, 71, 0.3)',
                        background: active
                          ? 'linear-gradient(180deg, #fae298, #c28316)'
                          : 'rgba(12, 5, 3, 0.56)',
                        color: active ? '#2b1004' : '#f0dec0',
                        boxShadow: active ? '0 2px 6px rgba(0,0,0,0.45)' : 'none',
                      }}
                    >
                      {p.short} {p.label}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 10.5, color: '#d7c094' }}>
                <span style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>0.5s</span>
                <input
                  type="range"
                  aria-label="AI 思考速度滑块"
                  className="xiang-range"
                  min={500}
                  max={5000}
                  step={100}
                  disabled={isSpeedLockedByOwner}
                  value={effectiveAiSpeedMs}
                  onChange={(e) => handleSetAiSpeed(Number(e.target.value))}
                  style={{ flex: 1, opacity: isSpeedLockedByOwner ? 0.55 : 1 }}
                />
                <span style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>5.0s</span>
              </div>
              {speedLockHint && (
                <div style={{ fontSize: 10.5, color: '#fde68a', fontWeight: 700 }}>
                  {speedLockHint}
                </div>
              )}
            </div>

            <ServerConfigControl dense={isCompactH} />

            {/* Version & In-App Auto-Update Check */}
            <div
              style={{
                background: 'rgba(18, 6, 4, 0.54)',
                border: '1px solid rgba(230,182,71,0.28)',
                boxShadow: 'inset 0 1px 0 rgba(255, 232, 178, 0.08)',
                borderRadius: 10,
                padding: isCompactH ? '4px 8px' : '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: isCompactH ? 3 : 5,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: isCompactH ? 6 : 8 }}>
                  <img
                    src="./art/dock_update.webp"
                    alt="版本更新宝匣"
                    draggable={false}
                    style={{
                      width: isCompactH ? 22 : 26,
                      height: isCompactH ? 22 : 26,
                      objectFit: 'contain',
                      flexShrink: 0,
                      filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.65))',
                    }}
                  />
                  <div>
                    <div style={{ fontSize: isCompactH ? 11.5 : 12.5, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      版本与检查更新 {hasAppUpdate && <span style={{ color: '#f87171' }}>● 有新版</span>}
                    </div>
                    <div style={{ fontSize: isCompactH ? 10 : 11, color: '#d7c094' }}>
                      当前版本：v{APP_VERSION} (Build {APP_VERSION_CODE})
                    </div>
                  </div>
                </div>
                {onCheckUpdate && (
                  <button
                    type="button"
                    disabled={checkingUpdate}
                    onClick={async () => {
                      soundEngine.playClick();
                      setCheckingUpdate(true);
                      setUpdateCheckMsg(null);
                      try {
                        const res = await onCheckUpdate();
                        if (!res.hasUpdate) {
                          setUpdateCheckMsg(
                            res.status === 'offline'
                              ? '当前未连接网络，暂无法检查更新'
                              : '✓ 当前已是最新版本',
                          );
                        }
                      } finally {
                        setCheckingUpdate(false);
                      }
                    }}
                    className={hasAppUpdate ? 'btn-gold' : 'btn-wood'}
                    style={{ padding: isCompactH ? '3px 12px' : '5px 14px', fontSize: isCompactH ? 11 : 11.5 }}
                  >
                    {checkingUpdate ? '检查中...' : '检查更新'}
                  </button>
                )}
              </div>
              {updateCheckMsg && <div style={{ fontSize: 11, color: '#86efac' }}>{updateCheckMsg}</div>}
            </div>

            {onOpenRealName && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  background: 'rgba(18, 6, 4, 0.54)',
                  border: '1px solid rgba(230,182,71,0.26)',
                  boxShadow: 'inset 0 1px 0 rgba(255, 232, 178, 0.08)',
                  borderRadius: 10,
                  padding: isCompactH ? '4px 9px' : '8px 10px',
                }}
              >
                <span style={{ fontSize: isCompactH ? 11.5 : 12.5, fontWeight: 700 }}>实名防沉迷认证</span>
                {realNameVerified ? (
                  <span style={{ fontSize: 11.5, color: '#6ee7b7', fontWeight: 700 }}>✓ 已完成实名认证</span>
                ) : (
                  <button
                    type="button"
                    className="btn-gold"
                    style={{ padding: isCompactH ? '3px 12px' : '4px 14px', fontSize: isCompactH ? 11 : 12 }}
                    onClick={() => {
                      soundEngine.playClick();
                      onOpenRealName();
                    }}
                  >
                    前往认证
                  </button>
                )}
              </div>
            )}

            {onLogout && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: isCompactH ? 0 : 2 }}>
                <button
                  type="button"
                  className="btn-red"
                  style={{ padding: isCompactH ? '4px 16px' : '7px 20px', fontSize: isCompactH ? 11.5 : 12.5 }}
                  onClick={() => {
                    soundEngine.playClick();
                    onLogout();
                  }}
                >
                  返回登录页 / 切换模式
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

/* ===== Real-Name Compliance Modal ===== */
export const RealNameModal: React.FC<{
  onClose: () => void;
  onSubmit: (realName: string, idNumber: string) => Promise<void>;
}> = ({ onClose, onSubmit }) => {
  const [name, setName] = useState('');
  const [idCard, setIdCard] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleGo = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (name.trim().length < 2) {
      setErr('请输入真实姓名');
      return;
    }
    if (!/^\d{17}[\dXx]$/.test(idCard.trim())) {
      setErr('请输入 18 位有效身份证号');
      return;
    }
    setBusy(true);
    try {
      await onSubmit(name.trim(), idCard.trim());
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : '认证失败，请重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="实名认证 (合规防沉迷)" subtitle="依据国家新闻出版署规定，请完成实名信息登记" onClose={onClose} width={420}>
      <form onSubmit={handleGo} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 2 }}>
          <img
            src="./art/ui_imperial_scroll_seal.webp"
            alt="御赐实名玉卷"
            draggable={false}
            style={{
              height: 56,
              width: 'auto',
              objectFit: 'contain',
              display: 'block',
              filter: 'drop-shadow(0 4px 10px rgba(0, 0, 0, 0.65))',
            }}
          />
        </div>
        <input
          type="text"
          placeholder="真实姓名"
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={{
            height: 36,
            borderRadius: 8,
            border: '1px solid rgba(230,182,71,0.45)',
            background: 'rgba(18, 6, 4, 0.58)',
            boxShadow: 'inset 0 1px 4px rgba(0, 0, 0, 0.5)',
            color: '#fff',
            padding: '0 12px',
          }}
        />
        <input
          type="text"
          placeholder="18位身份证号"
          value={idCard}
          onChange={(e) => setIdCard(e.target.value)}
          style={{
            height: 36,
            borderRadius: 8,
            border: '1px solid rgba(230,182,71,0.45)',
            background: 'rgba(18, 6, 4, 0.58)',
            boxShadow: 'inset 0 1px 4px rgba(0, 0, 0, 0.5)',
            color: '#fff',
            padding: '0 12px',
          }}
        />
        {err && <div style={{ fontSize: 12, color: '#fca5a5' }}>{err}</div>}
        <button type="submit" disabled={busy} className="btn-gold" style={{ height: 38, fontSize: 14 }}>
          {busy ? '核验中...' : '提交实名认证'}
        </button>
      </form>
    </ModalShell>
  );
};

/* ===== Authentic Youxian Penghu Rules Guide Modal (3-Tab Illustrated Cards) ===== */
export const RulesModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [tab, setTab] = useState<'deck' | 'actions' | 'hu'>('deck');
  const vp = useViewport();
  const isNarrow = vp.width < 520;

  return (
    <ModalShell title="湖南攸县碰胡玩法说明" subtitle="正宗四人碰胡子规则图解" onClose={onClose} width={600}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5, lineHeight: 1.6, color: '#f3e5c8' }}>
        {/* 3 Segmented Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 5,
            padding: 3,
            borderRadius: 11,
            background: 'rgba(12, 5, 3, 0.62)',
            border: '1px solid rgba(236, 190, 82, 0.34)',
          }}
        >
          {(
            [
              ['deck', '字牌与发牌'],
              ['actions', '吃碰扫跑提'],
              ['hu', '经典胡型加番'],
            ] as const
          ).map(([id, label]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setTab(id);
                }}
                style={{
                  padding: '5px 6px',
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: 800,
                  border: active ? '1px solid #fef08a' : '1px solid transparent',
                  background: active ? 'linear-gradient(180deg, #fae298, #c28316)' : 'transparent',
                  color: active ? '#2b1004' : '#e6d3ad',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {tab === 'deck' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div style={{ display: 'flex', flexDirection: isNarrow ? 'column' : 'row', alignItems: isNarrow ? 'flex-start' : 'center', gap: isNarrow ? 8 : 12, background: 'rgba(18, 6, 4, 0.56)', border: '1px solid rgba(236,190,82,0.28)', padding: 10, borderRadius: 10 }}>
              <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                <TileSVG value={2} isBig={false} size="xs" />
                <TileSVG value={7} isBig={false} size="xs" />
                <TileSVG value={10} isBig={false} size="xs" />
                <TileSVG value={2} isBig={true} size="xs" />
                <TileSVG value={7} isBig={true} size="xs" />
                <TileSVG value={10} isBig={true} size="xs" />
              </div>
              <div>
                <div style={{ color: '#fde047', fontWeight: 800, marginBottom: 2 }}>80 张传统湖南字牌（闲逸碰胡权威规则）</div>
                小写「一~十」、大写「壹~拾」各 4 张。其中<strong style={{ color: '#fca5a5' }}>二、七、十 / 贰、柒、拾</strong>为朱砂红字，其余为墨黑字。
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : 'repeat(3, 1fr)', gap: 8 }}>
              {[
                ['4 人发牌与起手分', '庄家起手 15 张（不示众）、闲家各 14 张，余 23 张底牌。起手每坎「起手摸」每人 2 倍，起手提每人 10 倍。'],
                ['明暗展示规范', '手坎暗放不示众、暗偎全暗、亮偎「两暗一明」、提牌「三暗一明」、跑牌四张全明，严防信息泄露。'],
                ['零胡息与五福报警', '无 15 胡息门槛；凑齐「四清」且手牌仅剩一对时自动触发「五福报警」，随后成胡按五福/跑双 40 倍大番！'],
              ].map(([t, d]) => (
                <div key={t} style={{ background: 'rgba(18, 6, 4, 0.56)', border: '1px solid rgba(230,182,71,0.24)', borderRadius: 9, padding: '8px 10px' }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#fde047', marginBottom: 3 }}>{t}</div>
                  <div style={{ fontSize: 11, color: '#e6d3ad' }}>{d}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'actions' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ background: 'rgba(16, 104, 68, 0.3)', border: '1px solid rgba(110, 231, 183, 0.4)', borderRadius: 9, padding: '6px 10px', fontSize: 11.5 }}>
              <strong style={{ color: '#6ee7b7' }}>动作优先级与有胡必胡：</strong>
              胡 &gt; 提(三暗一明) &gt; 跑(全明) &gt; 偎/亮偎(两暗一明) &gt; 碰 &gt; 吃；<strong>有胡必胡（默认开启）</strong>：可胡时不可过，多家同胡按自摸 &gt; 下家 &gt; 对家 &gt; 上家顺位抢胡。
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : '1fr 1fr', gap: 8 }}>
              <div style={{ background: 'rgba(18, 6, 4, 0.56)', border: '1px solid rgba(230,182,71,0.26)', borderRadius: 9, padding: '8px 10px', display: 'flex', flexDirection: isNarrow ? 'column' : 'row', gap: isNarrow ? 6 : 9, alignItems: isNarrow ? 'flex-start' : 'center' }}>
                <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                  <TileSVG value={2} isBig={true} size="xs" />
                  <TileSVG value={7} isBig={true} size="xs" />
                  <TileSVG value={10} isBig={true} size="xs" />
                </div>
                <div style={{ fontSize: 11.5, lineHeight: 1.55 }}>
                  <strong style={{ color: '#fde047' }}>基础喜分（摸 / 放）：</strong>碰 1/3 倍 · 偎(扫) 2 倍 · 跑 4/12 倍 · 提 8 倍 · 起手摸 2 倍 · 起手提 10 倍。吃牌同张须下比，过张成臭。
                </div>
              </div>
              <div style={{ background: 'rgba(18, 6, 4, 0.56)', border: '1px solid rgba(230,182,71,0.26)', borderRadius: 9, padding: '8px 10px', display: 'flex', flexDirection: isNarrow ? 'column' : 'row', gap: isNarrow ? 6 : 9, alignItems: isNarrow ? 'flex-start' : 'center' }}>
                <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                  <TileSVG value={5} isBig={false} size="xs" />
                  <TileSVG value={5} isBig={false} size="xs" />
                  <TileSVG value={5} isBig={false} size="xs" />
                  <TileSVG value={5} isBig={false} size="xs" />
                </div>
                <div style={{ fontSize: 11.5, lineHeight: 1.55 }}>
                  <strong style={{ color: '#fde047' }}>三大 &amp; 四清喜分：</strong>已有 2 组碰/偎/坎/跑/提再碰偎为<strong>三大</strong>（碰 5/15 倍 · 偎 6 倍）；已有 3 组为<strong>四清</strong>（碰 5/30 倍 · 偎 6 倍）！
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'hu' && (
          <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : '1fr 1fr', gap: 7 }}>
            {[
              ['常规胡型（自摸 / 放炮）', '平胡 4/12 · 碰胡 5/15 · 偎胡 6 · 跑/破跑胡 8/24 · 提胡 12'],
              ['三大 & 四清成胡', '碰三大胡 9/27 · 偎三大胡 10 · 碰四清胡 9/42（包付 42 倍！）· 偎四清胡 10'],
              ['天地胡 & 特级大番', '天胡 每人 20 倍（消起手龙/坎分）· 地胡 庄家包付 24 倍 · 小七对 / 双龙 / 五福 / 跑双 均 40 倍大番！'],
              ['有胡必胡 & 顺位抢胡', '有胡必胡（默认开启：可胡时不可过，多家同胡按自摸 > 下家 > 对家 > 上家顺位抢胡）；叠加红胡/黑胡/对子胡翻倍、中庄连中与翻醒/跟醒。'],
            ].map(([title, desc]) => (
              <div
                key={title}
                style={{
                  background: 'rgba(18, 6, 4, 0.56)',
                  border: '1px solid rgba(230,182,71,0.28)',
                  borderRadius: 9,
                  padding: '8px 10px',
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: '#fde047', marginBottom: 3 }}>{title}</div>
                <div style={{ fontSize: 11, color: '#f3e5c8' }}>{desc}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

/* ===== 单机自定义开局面板 (Offline Match Setup) ===== */
export interface OfflineLaunchOptions {
  difficulty: AiDifficultyVM;
  subMode: 'gold' | 'custom';
  tier?: GoldTier;
  config: RoomConfigVM;
  initialDealerSeat?: SeatIndex;
}

export const OfflineSetupModal: React.FC<{
  initialDifficulty?: AiDifficultyVM;
  initialSubMode?: 'gold' | 'custom';
  localCoins: number;
  onClose: () => void;
  onStart: (opts: OfflineLaunchOptions) => void;
}> = ({
  initialDifficulty = 'NORMAL',
  initialSubMode = 'custom',
  localCoins,
  onClose,
  onStart,
}) => {
  const [difficulty, setDifficulty] = useState<AiDifficultyVM>(initialDifficulty);
  const [subMode, setSubMode] = useState<'gold' | 'custom'>(initialSubMode);
  const [tier, setTier] = useState<GoldTier>('BEGINNER');
  const [themePrefs, setThemePrefs] = useThemePrefs();
  const [cfg, setCfg] = useState<RoomConfigVM>({
    ...DEFAULT_ROOM_CONFIG,
    baseScore: themePrefs.customBaseScore,
    mode: 'practice',
  });
  const vp = useViewport();
  const isCompactH = vp.height <= 430;
  const isPortrait = vp.isNarrowPortrait;

  const OptionBtn: React.FC<{ active: boolean; label: string; onClick: () => void }> = ({
    active,
    label,
    onClick,
  }) => (
    <button
      type="button"
      onClick={() => {
        soundEngine.playClick();
        onClick();
      }}
      style={{
        padding: isCompactH ? '2.5px 8px' : '5px 11px',
        minHeight: isCompactH ? 25 : 28,
        borderRadius: 8,
        fontSize: isCompactH ? 11 : 12,
        fontWeight: 700,
        border: active ? '1.5px solid #ffe48a' : '1px solid rgba(230,182,71,0.35)',
        background: active ? 'linear-gradient(180deg, #f3c85c, #ba7f19)' : 'rgba(18, 6, 4, 0.54)',
        color: active ? '#2b1005' : '#f0dec0',
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </button>
  );

  const handleLaunch = () => {
    soundEngine.playClick();
    if (subMode === 'gold') {
      const tCfg = GOLD_TIER_CONFIGS[tier];
      onStart({
        difficulty,
        subMode: 'gold',
        tier,
        config: {
          ...DEFAULT_ROOM_CONFIG,
          rounds: 4,
          baseScore: tCfg.baseScore,
          mode: 'gold',
          tierId: tier,
        },
      });
    } else {
      onStart({
        difficulty,
        subMode: 'custom',
        config: { ...cfg, mode: 'practice' },
      });
    }
  };

  return (
    <ModalShell
      title="单机对局设置"
      subtitle={isCompactH ? undefined : '100% 离线畅玩 · 自动保存进度随时续玩'}
      onClose={onClose}
      width={600}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} className="btn-wood" style={{ padding: isCompactH ? '4px 16px' : '7px 18px', fontSize: 12.5 }}>
            取消
          </button>
          <button type="button" onClick={handleLaunch} className="btn-jade" style={{ padding: isCompactH ? '4px 20px' : '7px 26px', fontSize: 13 }}>
            立即开始单机对局
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 4 : 8 }}>
        {/* 1. AI Difficulty Selector */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700, marginBottom: isCompactH ? 3 : 5 }}>
            <img
              src="./art/emblem_folding_fan.webp"
              alt=""
              aria-hidden="true"
              draggable={false}
              style={{ width: isCompactH ? 18 : 22, height: isCompactH ? 18 : 22, objectFit: 'contain', filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.55))' }}
            />
            <span>AI 智能难度</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: isCompactH ? 5 : 8 }}>
            {(['EASY', 'NORMAL', 'HARD'] as const).map((d) => {
              const meta = AI_DIFFICULTY_META[d];
              const active = difficulty === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setDifficulty(d);
                  }}
                  style={{
                    padding: isCompactH ? '4px 7px' : '7px 8px',
                    borderRadius: 9,
                    textAlign: 'left',
                    border: active ? `1.5px solid ${meta.color}` : '1px solid rgba(230,182,71,0.28)',
                    background: active ? 'rgba(180, 115, 22, 0.28)' : 'rgba(18, 6, 4, 0.58)',
                    display: isCompactH ? 'flex' : 'block',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                  }}
                >
                  <div style={{ fontSize: isCompactH ? 11.5 : 13, fontWeight: 900, color: meta.color, whiteSpace: 'nowrap' }}>{meta.label}</div>
                  {isCompactH ? (
                    <span style={{ fontSize: 9.5, color: '#cbb78e', whiteSpace: 'nowrap' }}>{meta.shortLabel}</span>
                  ) : (
                    <div style={{ fontSize: 10, color: '#d8c5a0', marginTop: 2, lineHeight: 1.35 }}>
                      {meta.desc}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 1.5. AI Thinking Speed Quick Presets */}
        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '74px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>AI 速度</span>
          <div style={{ display: 'flex', gap: isCompactH ? 4 : 6, flexWrap: 'wrap' }}>
            {AI_SPEED_PRESETS.map((p) => (
              <OptionBtn
                key={p.ms}
                active={themePrefs.aiThinkDelayMs === p.ms}
                label={`${p.short} ${p.label}`}
                onClick={() => setThemePrefs({ aiThinkDelayMs: p.ms })}
              />
            ))}
          </div>
        </div>

        {/* 2. Sub-Mode: Gold vs Custom Rules */}
        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '74px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>单机玩法</span>
          <div style={{ display: 'flex', gap: isCompactH ? 5 : 8, flexWrap: 'wrap' }}>
            <OptionBtn
              active={subMode === 'custom'}
              label="自由约局 (4/8/16局)"
              onClick={() => setSubMode('custom')}
            />
            <OptionBtn
              active={subMode === 'gold'}
              label={`单机金币场 (余额 ${formatAssetAmount(localCoins)})`}
              onClick={() => setSubMode('gold')}
            />
          </div>
        </div>

        {subMode === 'gold' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: isCompactH ? 6 : 8 }}>
            {(['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const).map((key) => {
              const t = GOLD_TIER_CONFIGS[key];
              const active = tier === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setTier(key);
                  }}
                  style={{
                    padding: isCompactH ? '7px 6px' : '10px 8px',
                    borderRadius: 10,
                    textAlign: 'center',
                    border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.3)',
                    background: active ? 'rgba(168,28,28,0.45)' : 'rgba(18, 6, 4, 0.54)',
                  }}
                >
                  <div style={{ fontSize: isCompactH ? 13 : 14, fontWeight: 900, color: '#fff6d6' }}>{t.name}</div>
                  <div style={{ fontSize: 11.5, color: '#fde047', marginTop: 2 }}>底分 {t.baseScore}</div>
                  <div style={{ fontSize: 10, color: '#cbd5e1', marginTop: 2 }}>
                    建议 {t.minGold.toLocaleString()} 金币
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 4 : 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '74px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
              <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>局数醒牌</span>
              <div style={{ display: 'flex', gap: isCompactH ? 4 : 7, flexWrap: 'wrap', alignItems: 'center' }}>
                <OptionBtn active={cfg.rounds === 4} label="4局" onClick={() => setCfg({ ...cfg, rounds: 4 })} />
                <OptionBtn active={cfg.rounds === 8} label="8局" onClick={() => setCfg({ ...cfg, rounds: 8 })} />
                <OptionBtn active={cfg.rounds === 16} label="16局" onClick={() => setCfg({ ...cfg, rounds: 16 })} />
                <span aria-hidden="true" style={{ width: 1, height: 14, background: 'rgba(245, 203, 92, 0.34)' }} />
                <OptionBtn active={cfg.xingMode === 'fan'} label="翻醒" onClick={() => setCfg({ ...cfg, xingMode: 'fan' })} />
                <OptionBtn active={cfg.xingMode === 'gen'} label="跟醒" onClick={() => setCfg({ ...cfg, xingMode: 'gen' })} />
                <OptionBtn active={cfg.xingMode === 'none'} label="无醒" onClick={() => setCfg({ ...cfg, xingMode: 'none' })} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '74px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
              <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>底分设置</span>
              <div
                style={
                  vp.width <= 430
                    ? { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }
                    : { display: 'flex', gap: isCompactH ? 4 : 6, flexWrap: 'wrap' }
                }
              >
                {CUSTOM_BASE_SCORES.map((bs) => (
                  <OptionBtn
                    key={bs}
                    active={cfg.baseScore === bs}
                    label={`${bs}分`}
                    onClick={() => {
                      setCfg({ ...cfg, baseScore: bs });
                      setThemePrefs({ customBaseScore: bs });
                    }}
                  />
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '74px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
              <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>单局封顶</span>
              <div style={{ display: 'flex', gap: isCompactH ? 4 : 7, flexWrap: 'wrap' }}>
                {[64, 128, 256, 0].map((cap) => (
                  <OptionBtn
                    key={cap}
                    active={cfg.maxCap === cap}
                    label={cap === 0 ? '不封顶' : `${cap}分封顶`}
                    onClick={() => setCfg({ ...cfg, maxCap: cap })}
                  />
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '74px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
              <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>特色规则</span>
              <div style={{ display: 'flex', gap: isCompactH ? 5 : 8, flexWrap: 'wrap' }}>
                {[
                  {
                    checked: cfg.zhongZhuang,
                    label: '中庄连中',
                    onToggle: () => setCfg({ ...cfg, zhongZhuang: !cfg.zhongZhuang, lianZhong: !cfg.zhongZhuang }),
                  },
                  {
                    checked: cfg.biHu,
                    label: '有胡必胡（可胡不可过·按序抢胡）',
                    onToggle: () => setCfg({ ...cfg, biHu: !cfg.biHu }),
                  },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      opt.onToggle();
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: isCompactH ? '2.5px 9px' : '5px 11px',
                      minHeight: isCompactH ? 25 : 28,
                      borderRadius: 8,
                      fontSize: isCompactH ? 11 : 12,
                      fontWeight: 700,
                      border: opt.checked ? '1px solid #f5cb5c' : '1px solid rgba(230,182,71,0.3)',
                      background: opt.checked
                        ? 'linear-gradient(180deg, rgba(164, 96, 18, 0.36), rgba(74, 34, 8, 0.44))'
                        : 'rgba(18, 6, 4, 0.54)',
                      color: '#fff6df',
                    }}
                  >
                    <span
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: 4,
                        background: opt.checked ? 'linear-gradient(180deg, #fde047, #ca8a04)' : 'rgba(255,255,255,0.12)',
                        color: '#3b1106',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 10,
                        fontWeight: 900,
                      }}
                    >
                      {opt.checked ? '✓' : ''}
                    </span>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};

/* ===== 需联网确认弹窗 (Online-Only Feature Confirmation) ===== */
export const OnlineRequiredModal: React.FC<{
  featureName: string;
  onCancel: () => void;
  onConfirmSwitch: () => void;
}> = ({ featureName, onCancel, onConfirmSwitch }) => (
  <ModalShell
    title="联机专属功能"
    subtitle="当前处于离线单机模式"
    onClose={onCancel}
    width={436}
  >
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center', padding: '4px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <img
          src="./art/ui_imperial_scroll_seal.webp"
          alt="联机茶楼玉卷"
          draggable={false}
          style={{
            height: 64,
            width: 'auto',
            objectFit: 'contain',
            display: 'block',
            filter: 'drop-shadow(0 5px 12px rgba(0, 0, 0, 0.65))',
          }}
        />
      </div>
      <div style={{ fontSize: 13.5, color: '#f8e5b8', lineHeight: 1.6 }}>
        <strong style={{ color: '#fde047' }}>【{featureName}】</strong>需要连接联机服务器后方可使用。
        <br />
        是否立即切换至<strong>联机模式</strong>？（单机本地存档与金币将为您完整保留）
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 12 }}>
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onCancel();
          }}
          className="btn-wood"
          style={{ padding: '8px 20px', fontSize: 13 }}
        >
          留在单机
        </button>
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onConfirmSwitch();
          }}
          className="btn-gold"
          style={{ padding: '8px 22px', fontSize: 13 }}
        >
          立即切换联机
        </button>
      </div>
    </div>
  </ModalShell>
);

/* ===== 牌桌牌型速查浮窗 (In-Table Quick Scoring Reference — 闲逸碰胡权威倍数表) ===== */
const SCORING_ACTION_ITEMS = [
  ['起手摸(坎) / 起手提', '2倍 / 10倍', false],
  ['碰(摸/放) · 偎(扫)', '1/3倍 · 2倍', false],
  ['跑(摸/放) · 提', '4/12倍 · 8倍', false],
  ['碰三大 / 偎三大', '5/15倍 · 6倍', false],
  ['碰四清 / 偎四清', '5/30倍 · 6倍', true],
] as const;

const SCORING_HU_ITEMS = [
  ['平胡 / 碰胡 / 偎胡', '4/12 · 5/15 · 6', false],
  ['跑(破跑)胡 / 提胡', '8/24 · 12倍', false],
  ['碰三大胡 / 偎三大胡', '9/27 · 10倍', true],
  ['碰四清胡 / 偎四清胡', '9/42 · 10倍', true],
  ['天胡 / 地胡', '20倍 / 庄包24', true],
  ['小七对 / 双龙 / 五福 / 跑双', '40倍大番', true],
  ['红胡 / 黑胡 / 连中 / 翻醒', '翻倍 + 醒牌加分', false],
] as const;

export const ScoringQuickModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const vp = useViewport();
  const isShort = vp.height <= 430;
  const renderRow = ([name, val, highlight]: readonly [string, string, boolean]) => (
    <div
      key={name}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 6,
        padding: isShort ? '3.5px 7px' : '5px 8px',
        borderRadius: 8,
        background: highlight
          ? 'linear-gradient(95deg, rgba(138, 22, 20, 0.46), rgba(58, 16, 10, 0.62))'
          : 'rgba(18, 6, 4, 0.58)',
        border: highlight
          ? '1px solid rgba(248, 113, 113, 0.58)'
          : '1px solid rgba(230,182,71,0.28)',
      }}
    >
      <span style={{ fontWeight: 700, color: '#fff6df', whiteSpace: 'nowrap', fontSize: isShort ? 10.5 : 11 }}>{name}</span>
      <span
        style={{
          background: highlight ? 'rgba(185, 28, 28, 0.65)' : 'rgba(180, 115, 22, 0.28)',
          border: highlight ? '1px solid #fde047' : '1px solid rgba(245, 203, 92, 0.45)',
          color: highlight ? '#fffbeb' : '#fde047',
          fontWeight: 800,
          fontSize: isShort ? 9.5 : 10,
          padding: '1px 6px',
          borderRadius: 999,
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
      >
        {val}
      </span>
    </div>
  );

  return (
    <ModalShell title="攸县碰胡 · 闲逸权威倍数速查" subtitle="自摸=每人给 · 放炮=出牌者包付 · 不中断牌局" onClose={onClose} width={590}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: isShort ? 5 : 8, fontSize: 11, color: '#f5e4c3' }}>
        <div
          style={{
            background: 'rgba(16, 104, 68, 0.3)',
            border: '1px solid rgba(110, 231, 183, 0.4)',
            borderRadius: 8,
            padding: isShort ? '4px 8px' : '5px 10px',
            fontSize: isShort ? 10.5 : 11.5,
          }}
        >
          <strong style={{ color: '#6ee7b7' }}>优先级与亮牌：</strong>
          胡 &gt; 提(三暗一明) &gt; 跑(全明) &gt; 偎/亮偎(两暗一明) &gt; 碰 &gt; 吃；四清剩一对触发「五福报警」。
        </div>

        {/* Group 1: In-Round Immediate Action Multipliers (5 items) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: isShort ? 3 : 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 900, color: '#f5cb5c', letterSpacing: 1 }}>
            <span style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, rgba(245,203,92,0.5), transparent)' }} />
            <span>局中即时动作分</span>
            <span style={{ flex: 1, height: 1, background: 'linear-gradient(270deg, rgba(245,203,92,0.5), transparent)' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: isShort ? 4 : 5 }}>
            {SCORING_ACTION_ITEMS.map(renderRow)}
          </div>
        </div>

        {/* Group 2: Winning Hu Fan Multipliers (7 items) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: isShort ? 3 : 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 900, color: '#fde047', letterSpacing: 1 }}>
            <span style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, rgba(253,224,71,0.55), transparent)' }} />
            <span>成胡大番倍率</span>
            <span style={{ flex: 1, height: 1, background: 'linear-gradient(270deg, rgba(253,224,71,0.55), transparent)' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: isShort ? 4 : 5 }}>
            {SCORING_HU_ITEMS.map(renderRow)}
          </div>
        </div>
      </div>
    </ModalShell>
  );
};
