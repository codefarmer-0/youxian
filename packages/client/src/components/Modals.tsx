import React, { useState } from 'react';
import { GOLD_TIER_CONFIGS, type GoldTier } from '@youxian/shared';
import {
  AI_DIFFICULTY_META,
  DEFAULT_ROOM_CONFIG,
  type AiDifficultyVM,
  type RoomConfigVM,
} from '../types/viewModel';
import { AudioSettings, soundEngine } from '../utils/audio';
import { CARD_BACKS, TABLE_THEMES, useThemePrefs } from '../utils/themePrefs';
import { useViewport } from '../utils/fullscreen';
import { APP_VERSION, APP_VERSION_CODE, type UpdateCheckResult } from '../services/updater';
import { formatAssetAmount } from './CurrencyUI';
import { TileSVG } from './TileSVG';
import { ServerConfigControl } from './ServerConfigControl';
import {
  MusicIcon,
  OnlineGlobeIcon,
  PackageUpdateIcon,
  PaletteIcon,
  SoundIcon,
  VoiceIcon,
} from './GuofengIcons';

/* ===== Reusable Native Mobile Game Chinese Scroll Plaque Modal Shell ===== */
export const ModalShell: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  width?: number;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, subtitle, onClose, width = 560, footer, children }) => {
  const vp = useViewport();
  const isShort = vp.height <= 420;
  return (
    <div className="modal-backdrop" onClick={onClose} style={{ padding: isShort ? '14px 10px 8px' : 12 }}>
      <div
        className="wood-panel animate-pop"
        style={{
          position: 'relative',
          width: `min(${width}px, 92vw)`,
          maxHeight: isShort ? 'calc(100dvh - 24px)' : '88dvh',
          marginTop: isShort ? 8 : 12,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'visible',
          border: '2px solid rgba(245, 203, 92, 0.78)',
          boxShadow:
            '0 22px 54px rgba(0, 0, 0, 0.82), 0 0 0 3px rgba(48, 18, 9, 0.9), inset 0 1px 0 rgba(255, 244, 196, 0.4)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Protruding Sculpted Gilded Top Title Plaque */}
        <div
          style={{
            alignSelf: 'center',
            marginTop: isShort ? -16 : -20,
            marginBottom: subtitle ? 1 : 2,
            padding: isShort ? '3px 22px' : '5px 28px',
            borderRadius: 999,
            background: 'linear-gradient(180deg, #b91c1c 0%, #7f1010 60%, #4d0808 100%)',
            border: '2px solid #fde047',
            boxShadow:
              '0 4px 0 #380505, 0 8px 18px rgba(0,0,0,0.65), inset 0 1px 1px rgba(255,248,210,0.55)',
            textAlign: 'center',
            flexShrink: 0,
            zIndex: 3,
          }}
        >
          <div
            className="gold-text"
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: isShort ? 16.5 : 19,
              fontWeight: 900,
              letterSpacing: 2.2,
              lineHeight: 1.15,
              whiteSpace: 'nowrap',
            }}
          >
            {title}
          </div>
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
            zIndex: 5,
            width: isShort ? 30 : 34,
            height: isShort ? 30 : 34,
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

        {/* Scrollable Body */}
        <div
          style={{
            padding: isShort ? '8px 14px' : '12px 16px',
            overflowY: 'auto',
            flex: 1,
            minHeight: 0,
          }}
        >
          {children}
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
  const [cfg, setCfg] = useState<RoomConfigVM>({ ...initial });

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
        padding: '6px 12px',
        borderRadius: 8,
        fontSize: 12,
        fontWeight: 700,
        border: active ? '1.5px solid #ffe48a' : '1px solid rgba(230,182,71,0.35)',
        background: active
          ? 'linear-gradient(180deg, #f3c85c, #ba7f19)'
          : 'rgba(0,0,0,0.34)',
        color: active ? '#2b1005' : '#f0dec0',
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
        gap: 8,
        padding: '6px 10px',
        borderRadius: 8,
        border: checked ? '1px solid #34d399' : '1px solid rgba(230,182,71,0.3)',
        background: checked ? 'rgba(16, 108, 70, 0.42)' : 'rgba(0,0,0,0.3)',
        textAlign: 'left',
      }}
    >
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: 4,
          background: checked ? '#22c55e' : 'rgba(255,255,255,0.12)',
          color: '#052e16',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 11,
          fontWeight: 900,
        }}
      >
        {checked ? '✓' : ''}
      </span>
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#fff6df' }}>{label}</div>
        {desc && <div style={{ fontSize: 10, color: '#cbb78e' }}>{desc}</div>}
      </div>
    </button>
  );

  return (
    <ModalShell
      title="创建攸县碰胡房间"
      subtitle="正宗湖南攸县四人碰胡 · 自由定制房规"
      onClose={onClose}
      width={580}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} className="btn-wood" style={{ padding: '7px 18px', fontSize: 13 }}>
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
            style={{ padding: '7px 26px', fontSize: 14 }}
          >
            {creating ? '正在创建...' : '立即创建房间'}
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#e6b647', fontWeight: 700 }}>局数人数</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <OptionBtn active={cfg.rounds === 4} label="4人 · 4局 (快速)" onClick={() => setCfg({ ...cfg, rounds: 4 })} />
            <OptionBtn active={cfg.rounds === 8} label="4人 · 8局 (1元宝)" onClick={() => setCfg({ ...cfg, rounds: 8 })} />
            <OptionBtn active={cfg.rounds === 16} label="4人 · 16局 (2元宝)" onClick={() => setCfg({ ...cfg, rounds: 16 })} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#e6b647', fontWeight: 700 }}>醒牌玩法</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <OptionBtn active={cfg.xingMode === 'fan'} label="翻醒 (下张加番)" onClick={() => setCfg({ ...cfg, xingMode: 'fan' })} />
            <OptionBtn active={cfg.xingMode === 'gen'} label="跟醒 (同张加番)" onClick={() => setCfg({ ...cfg, xingMode: 'gen' })} />
            <OptionBtn active={cfg.xingMode === 'none'} label="无醒" onClick={() => setCfg({ ...cfg, xingMode: 'none' })} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#e6b647', fontWeight: 700 }}>单局封顶</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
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

        <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', alignItems: 'start', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#e6b647', fontWeight: 700, paddingTop: 6 }}>特色选项</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
            <TogglePill
              checked={cfg.zhongZhuang}
              label="中庄 / 连中"
              desc="连庄胡牌番数倍增"
              onToggle={() => setCfg({ ...cfg, zhongZhuang: !cfg.zhongZhuang, lianZhong: !cfg.zhongZhuang })}
            />
            <TogglePill
              checked={cfg.biHu}
              label="有胡必胡"
              desc="满足胡牌条件自动必胡"
              onToggle={() => setCfg({ ...cfg, biHu: !cfg.biHu })}
            />
            <TogglePill
              checked={cfg.aiFill}
              label="智能AI补位"
              desc="不足4人时一键补齐开局"
              onToggle={() => setCfg({ ...cfg, aiFill: !cfg.aiFill })}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#e6b647', fontWeight: 700 }}>房费支付</span>
          <div style={{ display: 'flex', gap: 8 }}>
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

  const pushDigit = (d: string) => {
    soundEngine.playClick();
    if (digits.length >= 6) return;
    const next = digits + d;
    setDigits(next);
    if (next.length === 6) {
      onJoin(next);
    }
  };

  return (
    <ModalShell title="加入好友房间" subtitle="请输入 6 位数字房间号" onClose={onClose} width={380}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 8, width: '100%' }}>
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              style={{
                height: 44,
                borderRadius: 8,
                border: digits[idx] ? '1.5px solid #f5cb5c' : '1px solid rgba(230,182,71,0.35)',
                background: 'rgba(0,0,0,0.42)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 22,
                fontWeight: 900,
                color: '#ffe594',
              }}
            >
              {digits[idx] || ''}
            </div>
          ))}
        </div>

        {error && <div style={{ color: '#fca5a5', fontSize: 12 }}>{error}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, width: '100%' }}>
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
              className="btn-wood"
              style={{ height: 40, fontSize: k.length > 1 ? 13 : 18 }}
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
          style={{ width: '100%', height: 38, fontSize: 14 }}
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
  onClose: () => void;
  onCheckUpdate?: () => Promise<UpdateCheckResult>;
  hasAppUpdate?: boolean;
  onOpenRealName?: () => void;
  realNameVerified?: boolean;
  onLogout?: () => void;
}> = ({
  audio,
  onUpdateAudio,
  onClose,
  onCheckUpdate,
  hasAppUpdate = false,
  onOpenRealName,
  realNameVerified,
  onLogout,
}) => {
  const packs = soundEngine.getAvailableVoicePacks();
  const hasMale = packs.includes('male');
  const [themePrefs, setThemePrefs] = useThemePrefs();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckMsg, setUpdateCheckMsg] = useState<string | null>(null);

  return (
    <ModalShell title="系统与影音设置" subtitle="国风音乐、出牌语音、音效与联机地址配置" onClose={onClose} width={470}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
        {/* Master Mute */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>总静音开关</span>
          <button
            type="button"
            className={audio.muted ? 'btn-red' : 'btn-jade'}
            style={{ padding: '4px 16px', fontSize: 12 }}
            onClick={() => onUpdateAudio({ muted: !audio.muted })}
          >
            {audio.muted ? '已静音' : '已开启'}
          </button>
        </div>

        {/* BGM Toggle + Volume */}
        <div
          style={{
            background: 'rgba(0,0,0,0.26)',
            border: '1px solid rgba(230,182,71,0.22)',
            borderRadius: 10,
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <MusicIcon size={14} /> 国风背景音乐 (BGM)
            </span>
            <button
              type="button"
              className={audio.bgmEnabled && !audio.muted ? 'btn-jade' : 'btn-wood'}
              style={{ padding: '3px 14px', fontSize: 11.5 }}
              onClick={() => onUpdateAudio({ bgmEnabled: !audio.bgmEnabled, muted: false })}
            >
              {audio.bgmEnabled && !audio.muted ? '开启' : '关闭'}
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, color: '#d7c094' }}>
            <span>音量</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audio.bgmVolume}
              onChange={(e) =>
                onUpdateAudio({ bgmVolume: Number(e.target.value), bgmEnabled: true, muted: false })
              }
              style={{ flex: 1, accentColor: '#e6b647' }}
            />
            <span style={{ width: 34, textAlign: 'right' }}>{Math.round(audio.bgmVolume * 100)}%</span>
          </div>
        </div>

        {/* SFX Toggle + Volume */}
        <div
          style={{
            background: 'rgba(0,0,0,0.26)',
            border: '1px solid rgba(230,182,71,0.22)',
            borderRadius: 10,
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <SoundIcon size={14} /> 牌桌落牌音效
            </span>
            <button
              type="button"
              className={audio.sfxEnabled && !audio.muted ? 'btn-jade' : 'btn-wood'}
              style={{ padding: '3px 14px', fontSize: 11.5 }}
              onClick={() => onUpdateAudio({ sfxEnabled: !audio.sfxEnabled, muted: false })}
            >
              {audio.sfxEnabled && !audio.muted ? '开启' : '关闭'}
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, color: '#d7c094' }}>
            <span>音量</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audio.sfxVolume}
              onChange={(e) =>
                onUpdateAudio({ sfxVolume: Number(e.target.value), sfxEnabled: true, muted: false })
              }
              onMouseUp={() => soundEngine.playTileClack()}
              style={{ flex: 1, accentColor: '#e6b647' }}
            />
            <span style={{ width: 34, textAlign: 'right' }}>{Math.round(audio.sfxVolume * 100)}%</span>
          </div>
        </div>

        {/* Voice Toggle + Pack Selector */}
        <div
          style={{
            background: 'rgba(0,0,0,0.26)',
            border: '1px solid rgba(230,182,71,0.22)',
            borderRadius: 10,
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <VoiceIcon size={14} /> 出牌与吃碰胡语音
            </span>
            <button
              type="button"
              className={audio.voiceEnabled && !audio.muted ? 'btn-jade' : 'btn-wood'}
              style={{ padding: '3px 14px', fontSize: 11.5 }}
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
                style={{ padding: '3px 12px', fontSize: 11.5 }}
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
                  style={{ padding: '3px 12px', fontSize: 11.5 }}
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
              style={{ padding: '3px 10px', fontSize: 11 }}
              onClick={() => soundEngine.playTileVoice(2, false)}
            >
              试听「小二」
            </button>
          </div>
        </div>

        {/* Table Theme & Card Back Picker */}
        <div
          style={{
            background: 'rgba(0,0,0,0.26)',
            border: '1px solid rgba(230,182,71,0.22)',
            borderRadius: 10,
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <PaletteIcon size={14} /> 牌桌皮肤与牌背
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {TABLE_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setThemePrefs({ tableTheme: t.id });
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 9px',
                  borderRadius: 8,
                  fontSize: 11,
                  fontWeight: 700,
                  border:
                    themePrefs.tableTheme === t.id
                      ? '1.5px solid #fde047'
                      : '1px solid rgba(230,182,71,0.3)',
                  background: themePrefs.tableTheme === t.id ? 'rgba(180,115,22,0.35)' : 'rgba(0,0,0,0.3)',
                  color: '#fff6df',
                }}
              >
                <span style={{ width: 12, height: 12, borderRadius: 3, background: t.swatch }} />
                {t.name}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {CARD_BACKS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setThemePrefs({ cardBack: b.id });
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 9px',
                  borderRadius: 8,
                  fontSize: 11,
                  fontWeight: 700,
                  border:
                    themePrefs.cardBack === b.id
                      ? '1.5px solid #6ee7b7'
                      : '1px solid rgba(230,182,71,0.3)',
                  background: themePrefs.cardBack === b.id ? 'rgba(16,104,68,0.38)' : 'rgba(0,0,0,0.3)',
                  color: '#fff6df',
                }}
              >
                <span style={{ width: 12, height: 12, borderRadius: 3, background: b.swatch }} />
                {b.name}
              </button>
            ))}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 5,
              borderTop: '1px solid rgba(230,182,71,0.18)',
            }}
          >
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4' }}>
                牌桌渲染引擎
              </div>
              <div style={{ fontSize: 10, color: '#cbb78e' }}>
                Three.js 真 3D 立体牌桌与实体骨牌（不支持时自动降级 2D）
              </div>
            </div>
            <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
              <button
                type="button"
                className={themePrefs.renderMode === '3d' ? 'btn-gold' : 'btn-wood'}
                style={{ padding: '4px 10px', fontSize: 11 }}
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
                style={{ padding: '4px 10px', fontSize: 11 }}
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
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingTop: 5,
                  borderTop: '1px solid rgba(230,182,71,0.18)',
                }}
              >
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4' }}>
                    3D 牌桌镜头视角
                  </div>
                  <div style={{ fontSize: 10, color: '#cbb78e' }}>
                    坐姿经典 3D 纵深感，或高俯视全景清晰看牌
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                  <button
                    type="button"
                    className={themePrefs.cameraPreset === 'classic3d' ? 'btn-gold' : 'btn-wood'}
                    style={{ padding: '4px 10px', fontSize: 11 }}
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
                    style={{ padding: '4px 10px', fontSize: 11 }}
                    onClick={() => {
                      soundEngine.playClick();
                      setThemePrefs({ cameraPreset: 'top3d' });
                    }}
                  >
                    高俯视 3D
                  </button>
                </div>
              </div>

              {/* 4-Tier 3D PBR / Auto-LOD Quality Segmented Control */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                  paddingTop: 5,
                  borderTop: '1px solid rgba(230,182,71,0.18)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4' }}>3D 画质与 PBR 材质</span>
                  <span style={{ fontSize: 10, color: '#cbb78e' }}>和田玉清漆 · 智能帧率调优</span>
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
                          background: active
                            ? 'linear-gradient(180deg, #fae298, #c28316)'
                            : 'transparent',
                          color: active ? '#2b1004' : '#e6d3ad',
                          boxShadow: active ? '0 2px 6px rgba(0,0,0,0.45)' : 'none',
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3D Interactive Hand Tiles & 3D Teahouse Lobby Toggles */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 6,
                  paddingTop: 5,
                  borderTop: '1px solid rgba(230,182,71,0.18)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    background: 'rgba(0,0,0,0.24)',
                    border: '1px solid rgba(236,190,82,0.2)',
                    borderRadius: 8,
                    padding: '5px 8px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#fff3c4' }}>3D 实体手牌</div>
                    <div style={{ fontSize: 9.5, color: '#cbb78e' }}>射线拾取拖拽</div>
                  </div>
                  <button
                    type="button"
                    className={themePrefs.hand3DEnabled ? 'btn-jade' : 'btn-wood'}
                    style={{ padding: '3px 9px', fontSize: 10.5, flexShrink: 0 }}
                    onClick={() => {
                      soundEngine.playClick();
                      setThemePrefs({ hand3DEnabled: !themePrefs.hand3DEnabled });
                    }}
                  >
                    {themePrefs.hand3DEnabled ? '3D手牌' : '2D手牌'}
                  </button>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    background: 'rgba(0,0,0,0.24)',
                    border: '1px solid rgba(236,190,82,0.2)',
                    borderRadius: 8,
                    padding: '5px 8px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#fff3c4' }}>3D 茶楼大厅</div>
                    <div style={{ fontSize: 9.5, color: '#cbb78e' }}>实景视差漫游</div>
                  </div>
                  <button
                    type="button"
                    className={themePrefs.lobby3DEnabled ? 'btn-jade' : 'btn-wood'}
                    style={{ padding: '3px 9px', fontSize: 10.5, flexShrink: 0 }}
                    onClick={() => {
                      soundEngine.playClick();
                      setThemePrefs({ lobby3DEnabled: !themePrefs.lobby3DEnabled });
                    }}
                  >
                    {themePrefs.lobby3DEnabled ? '3D茶楼' : '2D静态'}
                  </button>
                </div>
              </div>
            </>
          )}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 5,
              borderTop: '1px solid rgba(230,182,71,0.18)',
            }}
          >
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4' }}>
                精简 3D 动效（低配省电模式）
              </div>
              <div style={{ fontSize: 10, color: '#cbb78e' }}>
                关闭 3D 粒子/光尘/震屏，保留极速 120ms 轻柔过渡
              </div>
            </div>
            <button
              type="button"
              className={themePrefs.reducedMotion ? 'btn-gold' : 'btn-wood'}
              style={{ padding: '4px 12px', fontSize: 11, flexShrink: 0 }}
              onClick={() => {
                soundEngine.playClick();
                setThemePrefs({ reducedMotion: !themePrefs.reducedMotion });
              }}
            >
              {themePrefs.reducedMotion ? '已开启精简' : '完整 3D'}
            </button>
          </div>
        </div>

        <div style={{ paddingTop: 4, borderTop: '1px solid rgba(230,182,71,0.22)' }}>
          <ServerConfigControl />
        </div>

        {/* Version & In-App Auto-Update Check */}
        <div
          style={{
            background: 'rgba(0,0,0,0.28)',
            border: '1px solid rgba(230,182,71,0.26)',
            borderRadius: 10,
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <PackageUpdateIcon size={14} /> 版本与检查更新 {hasAppUpdate && <span style={{ color: '#f87171' }}>● 有新版</span>}
              </div>
              <div style={{ fontSize: 11, color: '#d7c094' }}>
                当前版本：v{APP_VERSION} (Build {APP_VERSION_CODE})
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
                style={{ padding: '5px 13px', fontSize: 11.5, minHeight: 34 }}
              >
                {checkingUpdate ? '检查中...' : '检查更新'}
              </button>
            )}
          </div>
          {updateCheckMsg && (
            <div style={{ fontSize: 11, color: '#86efac' }}>{updateCheckMsg}</div>
          )}
        </div>

        {onOpenRealName && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid rgba(230,182,71,0.22)' }}>
            <span style={{ fontSize: 13 }}>实名防沉迷认证</span>
            {realNameVerified ? (
              <span style={{ fontSize: 12, color: '#6ee7b7', fontWeight: 700 }}>✓ 已完成实名认证</span>
            ) : (
              <button
                type="button"
                className="btn-gold"
                style={{ padding: '4px 14px', fontSize: 12 }}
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

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, paddingTop: 4 }}>
          <button
            type="button"
            className="btn-wood"
            style={{ padding: '7px 14px', fontSize: 12 }}
            onClick={() => soundEngine.playAction('hu')}
          >
            试听胡牌音效
          </button>
          {onLogout && (
            <button
              type="button"
              className="btn-red"
              style={{ padding: '7px 18px', fontSize: 12 }}
              onClick={() => {
                soundEngine.playClick();
                onLogout();
              }}
            >
              返回登录页 / 切换模式
            </button>
          )}
        </div>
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
        <input
          type="text"
          placeholder="真实姓名"
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={{
            height: 36,
            borderRadius: 8,
            border: '1px solid rgba(230,182,71,0.45)',
            background: 'rgba(0,0,0,0.4)',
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
            background: 'rgba(0,0,0,0.4)',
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

/* ===== Authentic Youxian Penghu Rules Guide Modal ===== */
export const RulesModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <ModalShell title="湖南攸县碰胡玩法说明" subtitle="正宗四人碰胡子规则指南" onClose={onClose} width={620}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 12.5, lineHeight: 1.65, color: '#f3e5c8' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'rgba(0,0,0,0.28)', padding: 10, borderRadius: 10 }}>
        <div style={{ display: 'flex', gap: 4 }}>
          <TileSVG value={2} isBig={false} size="xs" />
          <TileSVG value={7} isBig={false} size="xs" />
          <TileSVG value={10} isBig={false} size="xs" />
          <TileSVG value={2} isBig={true} size="xs" />
          <TileSVG value={7} isBig={true} size="xs" />
          <TileSVG value={10} isBig={true} size="xs" />
        </div>
        <div>
          <strong style={{ color: '#f7cf63' }}>80 张传统字牌：</strong>
          小写「一~十」、大写「壹~拾」各 4 张。其中<strong>二、七、十 / 贰、柒、拾</strong>为朱砂红字，其余为墨黑字。
        </div>
      </div>

      <div>
        <h4 style={{ margin: '0 0 4px', color: '#f7cf63' }}>一、发牌与特色</h4>
        <p style={{ margin: 0 }}>
          4 人同桌，庄家起手 <strong>15 张</strong>，闲家各 <strong>14 张</strong>，剩余 <strong>23 张</strong>为底牌。攸县碰胡核心乐趣在于<strong>碰、扫（偎）、扫穿（提）、跑</strong>与<strong>无 15 胡息门槛</strong>的快节奏胡牌体验。
        </p>
      </div>

      <div>
        <h4 style={{ margin: '0 0 4px', color: '#f7cf63' }}>二、动作优先级与吃牌下比</h4>
        <p style={{ margin: 0 }}>
          动作优先级：<strong>胡 &gt; 提（扫穿） &gt; 跑 &gt; 扫（偎） &gt; 碰 &gt; 吃</strong>。吃牌仅限上家打出或自己翻出的牌；若手中仍有与所吃牌相同的牌，则必须同时组成合法门子<strong>下比</strong>；放弃碰/吃后形成<strong>过张（臭牌）</strong>，本圈内不可再对同牌执行该动作。
        </p>
      </div>

      <div>
        <h4 style={{ margin: '0 0 4px', color: '#f7cf63' }}>三、经典胡牌番型与计分</h4>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          <li><strong>平胡 / 碰胡 / 扫胡 / 跑胡 / 提胡</strong>：听牌后通过自摸、点炮、碰、扫、跑、提达成全牌成坎成句即可胡牌。</li>
          <li><strong>五福（重跑/双提）</strong>：单局累计扫/提/跑等特定大组合达成五福大番。</li>
          <li><strong>中庄 / 连中</strong>：庄家连庄获胜触发连中翻倍，刺激爽快。</li>
          <li><strong>红胡 / 黑胡 / 对子胡 / 天胡 / 地胡</strong>：全红、全黑、全碰对子及起手胡享有额外加番。</li>
          <li><strong>翻醒 / 跟醒</strong>：胡牌后按规则翻底牌定醒牌，手中与门子每含一张醒牌额外加分。</li>
        </ul>
      </div>
    </div>
  </ModalShell>
);

/* ===== 单机自定义开局面板 (Offline Match Setup) ===== */
export interface OfflineLaunchOptions {
  difficulty: AiDifficultyVM;
  subMode: 'gold' | 'custom';
  tier?: GoldTier;
  config: RoomConfigVM;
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
  const [cfg, setCfg] = useState<RoomConfigVM>({ ...DEFAULT_ROOM_CONFIG, mode: 'practice' });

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
        padding: '5px 11px',
        borderRadius: 8,
        fontSize: 12,
        fontWeight: 700,
        border: active ? '1.5px solid #ffe48a' : '1px solid rgba(230,182,71,0.35)',
        background: active ? 'linear-gradient(180deg, #f3c85c, #ba7f19)' : 'rgba(0,0,0,0.34)',
        color: active ? '#2b1005' : '#f0dec0',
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
      subtitle="100% 离线畅玩 · 自动保存进度随时续玩"
      onClose={onClose}
      width={600}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={onClose} className="btn-wood" style={{ padding: '7px 18px', fontSize: 13 }}>
            取消
          </button>
          <button type="button" onClick={handleLaunch} className="btn-jade" style={{ padding: '7px 26px', fontSize: 14 }}>
            立即开始单机对局
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {/* 1. AI Difficulty Selector */}
        <div>
          <div style={{ fontSize: 12, color: '#e6b647', fontWeight: 700, marginBottom: 6 }}>
            AI 智能难度
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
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
                    padding: '8px 8px',
                    borderRadius: 10,
                    textAlign: 'left',
                    border: active ? `1.5px solid ${meta.color}` : '1px solid rgba(230,182,71,0.28)',
                    background: active ? 'rgba(180, 115, 22, 0.28)' : 'rgba(0,0,0,0.34)',
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 900, color: meta.color }}>{meta.label}</div>
                  <div style={{ fontSize: 10, color: '#d8c5a0', marginTop: 2, lineHeight: 1.35 }}>
                    {meta.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Sub-Mode: Gold vs Custom Rules */}
        <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#e6b647', fontWeight: 700 }}>单机玩法</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <OptionBtn
              active={subMode === 'custom'}
              label="自由约局 (4/8/16局全房规)"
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
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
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
                    padding: '10px 8px',
                    borderRadius: 10,
                    textAlign: 'center',
                    border: active ? '1.5px solid #fde047' : '1px solid rgba(230,182,71,0.3)',
                    background: active ? 'rgba(168,28,28,0.45)' : 'rgba(0,0,0,0.34)',
                  }}
                >
                  <div style={{ fontSize: 14, fontWeight: 900, color: '#fff6d6' }}>{t.name}</div>
                  <div style={{ fontSize: 12, color: '#fde047', marginTop: 2 }}>底分 {t.baseScore}</div>
                  <div style={{ fontSize: 10, color: '#cbd5e1', marginTop: 2 }}>
                    建议 {t.minGold.toLocaleString()} 金币
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: '#e6b647', fontWeight: 700 }}>对局局数</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <OptionBtn active={cfg.rounds === 4} label="4局 (快速)" onClick={() => setCfg({ ...cfg, rounds: 4 })} />
                <OptionBtn active={cfg.rounds === 8} label="8局 (经典)" onClick={() => setCfg({ ...cfg, rounds: 8 })} />
                <OptionBtn active={cfg.rounds === 16} label="16局 (长局)" onClick={() => setCfg({ ...cfg, rounds: 16 })} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: '#e6b647', fontWeight: 700 }}>醒牌玩法</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <OptionBtn active={cfg.xingMode === 'fan'} label="翻醒" onClick={() => setCfg({ ...cfg, xingMode: 'fan' })} />
                <OptionBtn active={cfg.xingMode === 'gen'} label="跟醒" onClick={() => setCfg({ ...cfg, xingMode: 'gen' })} />
                <OptionBtn active={cfg.xingMode === 'none'} label="无醒" onClick={() => setCfg({ ...cfg, xingMode: 'none' })} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: '#e6b647', fontWeight: 700 }}>封顶与特色</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {[80, 128, 256, 0].map((cap) => (
                  <OptionBtn
                    key={cap}
                    active={cfg.maxCap === cap}
                    label={cap === 0 ? '不封顶' : `${cap}封顶`}
                    onClick={() => setCfg({ ...cfg, maxCap: cap })}
                  />
                ))}
                <OptionBtn
                  active={cfg.zhongZhuang}
                  label={cfg.zhongZhuang ? '✓ 中庄连中' : '关闭连中'}
                  onClick={() => setCfg({ ...cfg, zhongZhuang: !cfg.zhongZhuang, lianZhong: !cfg.zhongZhuang })}
                />
                <OptionBtn
                  active={cfg.biHu}
                  label={cfg.biHu ? '✓ 有胡必胡' : '可过胡'}
                  onClick={() => setCfg({ ...cfg, biHu: !cfg.biHu })}
                />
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
    width={400}
  >
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'center', padding: '4px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <OnlineGlobeIcon size={36} />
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

/* ===== 牌桌牌型速查浮窗 (In-Table Quick Scoring Reference) ===== */
export const ScoringQuickModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <ModalShell title="攸县碰胡 · 牌型与倍率速查" subtitle="对局中随时查阅，不中断当前牌局" onClose={onClose} width={540}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12, color: '#f5e4c3' }}>
      <div
        style={{
          background: 'rgba(16, 104, 68, 0.3)',
          border: '1px solid rgba(110, 231, 183, 0.4)',
          borderRadius: 9,
          padding: '7px 10px',
        }}
      >
        <strong style={{ color: '#6ee7b7' }}>动作优先级：</strong>
        胡 &gt; 提(扫穿) &gt; 跑 &gt; 扫(偎) &gt; 碰 &gt; 吃（手坎三张不可拆打，吃牌同张须下比）
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 6 }}>
        {[
          ['碰 / 扫', '+1 / +2 喜分'],
          ['跑 / 提', '+4 / +8 喜分'],
          ['起手提', '+10 喜分'],
          ['平胡 / 碰胡', '4分 / 5分'],
          ['扫胡 / 跑胡', '6分 / 8分'],
          ['破跑胡 / 提胡', '8分 / 12分'],
          ['天胡 / 地胡', '10分'],
          ['跑双', '16分'],
          ['五福 / 七小对 / 双龙', '40分大番'],
          ['红胡 / 大红胡 / 黑胡', '翻倍加番'],
          ['对子胡', '全对碰扫翻倍'],
          ['中庄 / 连中 / 翻醒', '连庄加倍 + 醒牌加分'],
        ].map(([name, val]) => (
          <div
            key={name}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              padding: '5px 8px',
              borderRadius: 7,
              background: 'rgba(0,0,0,0.34)',
              border: '1px solid rgba(230,182,71,0.25)',
            }}
          >
            <span style={{ fontWeight: 700, color: '#fff6df' }}>{name}</span>
            <span style={{ color: '#fde047', fontWeight: 800 }}>{val}</span>
          </div>
        ))}
      </div>
    </div>
  </ModalShell>
);
