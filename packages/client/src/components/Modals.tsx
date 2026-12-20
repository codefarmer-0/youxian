import React, { useEffect, useState } from 'react';
import {
  roomCardCostForRounds, ACTION_BASE_SCORES, ACTION_DISCARD_PACKAGE_SCORES, GOLD_TIER_CONFIGS,
  HU_BASE_SCORES, HU_DISCARD_PACKAGE_SCORES, HU_TYPE_LABELS,
  type GoldTier, type SeatIndex,
} from '@youxian/shared';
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
import { detectWebGLSupport } from '../utils/webglSupport';
import { api } from '../services/api';
import { parseRoomInvite } from '../services/roomInvite';
import { APP_VERSION, APP_VERSION_CODE, type UpdateCheckResult } from '../services/updater';
import { formatAssetAmount } from './CurrencyUI';
import { TileSVG } from './TileSVG';
import { ServerConfigControl } from './ServerConfigControl';
import { ModalShell, RuyiCloudEndSVG } from './ModalShell';
import {
  MusicIcon,
  PaletteIcon,
  SoundIcon,
  VoiceIcon,
} from './GuofengIcons';

export { ModalShell, RuyiCloudEndSVG };

/* ===== Create Room Modal (Full Youxian Penghu Rules) ===== */
export const CreateRoomModal: React.FC<{
  initial?: RoomConfigVM;
  onClose: () => void;
  onCreate: (cfg: RoomConfigVM) => void;
  creating?: boolean;
  error?: string | null;
}> = ({ initial = DEFAULT_ROOM_CONFIG, onClose, onCreate, creating = false, error }) => {
  const [themePrefs, setThemePrefs] = useThemePrefs();
  const [cfg, setCfg] = useState<RoomConfigVM>({
    ...initial,
    baseScore: initial === DEFAULT_ROOM_CONFIG ? themePrefs.customBaseScore : (initial.baseScore || themePrefs.customBaseScore),
    aiActionDelayMs: initial.aiActionDelayMs ?? themePrefs.aiThinkDelayMs,
  });
  const hasCustomExt = cfg.xingMode !== 'none' || cfg.maxCap !== 0 || cfg.zhongZhuang;
  const [showExtRules, setShowExtRules] = useState<boolean>(hasCustomExt);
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
      className="tactile-pill"
      onClick={() => {
        soundEngine.playClick();
        onClick();
      }}
      style={{
        padding: isCompactH ? '2.5px 8px' : '6px 11px',
        minHeight: 34,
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
      className="tactile-pill"
      onClick={() => {
        soundEngine.playClick();
        onToggle();
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 5,
        padding: isCompactH ? '3px 6px' : '5px 8px',
        minHeight: 34,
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
      title="创建闲逸碰胡房间"
      hideClose={creating}
      subtitle={isCompactH ? undefined : '标准闲逸碰胡四人局 · 可选扩展房规'}
      onClose={onClose}
      width={590}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ marginRight: 'auto', color: '#ffe594', fontSize: 12 }}>
            {error && <span role="alert" style={{ display: 'block', color: '#ffb9ae', overflowWrap: 'anywhere' }}>{error}</span>}
            {cfg.payMode === 'aa'
              ? `开局每人 1 元宝${cfg.rounds === 16 ? '，仅自己和 AI 时付 2 元宝' : ''}`
              : `开局房主付 ${roomCardCostForRounds(cfg.rounds)} 元宝`}
          </span>
              <button type="button" disabled={creating} onClick={onClose} className="btn-wood" style={{ padding: isCompactH ? '4px 15px' : '7px 18px', minHeight: 34, fontSize: 12.5 }}>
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
            style={{ padding: isCompactH ? '4px 20px' : '7px 26px', minHeight: 34, fontSize: 13 }}
          >
            {creating ? '正在创建...' : '立即创建房间'}
          </button>
        </div>
      }
    >
      <fieldset disabled={creating} style={{ margin: 0, padding: 0, border: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: isCompactH ? 4 : 8 }}>
        {/* Standard Xianyi Rules Status Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: isCompactH ? '4px 8px' : '6px 10px',
            borderRadius: 9,
            background: hasCustomExt
              ? 'rgba(146, 64, 14, 0.28)'
              : 'rgba(16, 104, 68, 0.28)',
            border: hasCustomExt
              ? '1px solid rgba(251, 191, 36, 0.45)'
              : '1px solid rgba(110, 231, 183, 0.42)',
            fontSize: isCompactH ? 10.5 : 11,
            color: hasCustomExt ? '#fef08a' : '#d1fae5',
          }}
        >
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <strong style={{ color: hasCustomExt ? '#fde047' : '#6ee7b7' }}>
              {hasCustomExt ? '已启用扩展房规：' : '闲逸标准规则：'}
            </strong>
            {hasCustomExt
              ? `${cfg.xingMode === 'fan' ? '翻醒 ' : cfg.xingMode === 'gen' ? '跟醒 ' : ''}${cfg.zhongZhuang ? '中庄连中 ' : ''}${cfg.maxCap ? `${cfg.maxCap}封顶` : ''}`.trim()
              : '起手坎落桌 · 碰后跑包付 · 双龙即止 · 四清主动报警'}
          </span>
          {hasCustomExt && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                setCfg({ ...cfg, xingMode: 'none', maxCap: 0, zhongZhuang: false, lianZhong: false });
              }}
              style={{
                padding: '1px 7px',
                borderRadius: 999,
                fontSize: 10,
                fontWeight: 800,
                background: 'rgba(253, 224, 71, 0.2)',
                border: '1px solid rgba(253, 224, 71, 0.6)',
                color: '#fef08a',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              恢复闲逸标准
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>局数人数</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: isCompactH ? 5 : 7 }}>
            <OptionBtn active={cfg.rounds === 4} label="4人 · 4局 (快速)" onClick={() => setCfg({ ...cfg, rounds: 4 })} />
            <OptionBtn active={cfg.rounds === 8} label="4人 · 8局" onClick={() => setCfg({ ...cfg, rounds: 8 })} />
            <OptionBtn active={cfg.rounds === 16} label="4人 · 16局" onClick={() => setCfg({ ...cfg, rounds: 16 })} />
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
          <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700 }}>核心选项</span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isPortrait ? 'repeat(auto-fit, minmax(112px, 1fr))' : 'repeat(2, minmax(0, 1fr))',
              gap: isCompactH ? 4 : 6,
            }}
          >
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
          <div style={{ display: 'flex', gap: isCompactH ? 5 : 7, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: isCompactH ? 5 : 7 }}>
              <OptionBtn active={cfg.payMode === 'host'} label="房主支付" onClick={() => setCfg({ ...cfg, payMode: 'host' })} />
              <OptionBtn active={cfg.payMode === 'aa'} label="AA 支付" onClick={() => setCfg({ ...cfg, payMode: 'aa' })} />
            </div>
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                setShowExtRules((v) => !v);
              }}
              style={{
                background: 'rgba(18, 6, 4, 0.5)',
                border: '1px solid rgba(230,182,71,0.34)',
                borderRadius: 8,
                padding: isCompactH ? '2.5px 8px' : '4px 10px',
                minHeight: 34,
                fontSize: 11,
                fontWeight: 700,
                color: '#e6c57a',
                whiteSpace: 'nowrap',
              }}
            >
              {showExtRules ? '收起扩展房规 ▲' : '扩展房规（醒牌/连中/封顶）▼'}
            </button>
          </div>
        </div>

        {showExtRules && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: isCompactH ? 4 : 7,
              padding: isCompactH ? '6px 8px' : '8px 10px',
              borderRadius: 10,
              background: 'rgba(12, 5, 3, 0.56)',
              border: '1px dashed rgba(230, 182, 71, 0.34)',
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
              <span style={{ fontSize: isCompactH ? 11 : 11.5, color: '#d4b46e', fontWeight: 700 }}>醒牌玩法</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: isCompactH ? 5 : 7 }}>
                <OptionBtn active={cfg.xingMode === 'none'} label="无醒 (闲逸标准)" onClick={() => setCfg({ ...cfg, xingMode: 'none' })} />
                <OptionBtn active={cfg.xingMode === 'fan'} label="翻醒 (下张加番)" onClick={() => setCfg({ ...cfg, xingMode: 'fan' })} />
                <OptionBtn active={cfg.xingMode === 'gen'} label="跟醒 (同张加番)" onClick={() => setCfg({ ...cfg, xingMode: 'gen' })} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
              <span style={{ fontSize: isCompactH ? 11 : 11.5, color: '#d4b46e', fontWeight: 700 }}>单局封顶</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: isCompactH ? 5 : 7 }}>
                {[0, 64, 128, 256].map((cap) => (
                  <OptionBtn
                    key={cap}
                    active={cfg.maxCap === cap}
                    label={cap === 0 ? '不封顶 (标准)' : `${cap}分封顶`}
                    onClick={() => setCfg({ ...cfg, maxCap: cap })}
                  />
                ))}
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '76px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
              <span style={{ fontSize: isCompactH ? 11 : 11.5, color: '#d4b46e', fontWeight: 700 }}>连庄加倍</span>
              <div>
                <TogglePill
                  checked={cfg.zhongZhuang}
                  label="中庄 / 连中"
                  desc="连庄额外翻倍（标准闲逸默认关闭）"
                  onToggle={() => setCfg({ ...cfg, zhongZhuang: !cfg.zhongZhuang, lianZhong: !cfg.zhongZhuang })}
                />
              </div>
            </div>
          </div>
        )}
      </fieldset>
    </ModalShell>
  );
};

/* ===== Join 6-Digit Room Modal ===== */
export const JoinRoomModal: React.FC<{
  onClose: () => void;
  onJoin: (code: string) => void;
  joining?: boolean;
  error?: string | null;
  onEdit?: () => void;
}> = ({ onClose, onJoin, joining = false, error, onEdit }) => {
  const [digits, setDigits] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [reading, setReading] = useState(false);
  const readVersion = React.useRef(0);
  const vp = useViewport();
  const sideBySide = vp.width >= 540 && vp.height <= 480;
  const complete = digits.length === 6;

  React.useLayoutEffect(() => {
    if (joining) {
      setReading(false);
      setPasteError('');
    }
    return () => { readVersion.current++; };
  }, [joining]);

  const edit = (next: string) => {
    readVersion.current++;
    setReading(false);
    setPasteError('');
    setDigits(next);
    onEdit?.();
  };

  const pressKey = (key: string) => {
    if (joining) return;
    soundEngine.playClick();
    if (key === '清空' || key === '退格') {
      edit(key === '清空' ? '' : digits.slice(0, -1));
    } else if (!complete) {
      const next = digits + key;
      edit(next);
      if (next.length === 6) onJoin(next);
    }
  };

  const confirm = () => {
    if (joining || reading || !complete) return;
    soundEngine.playClick();
    setPasteError('');
    onJoin(digits);
  };

  const fillInvite = (text: string) => {
    const code = parseRoomInvite(text);
    if (code) {
      edit(code);
    } else {
      readVersion.current++;
      setReading(false);
      setPasteError('未识别到房号，请核对或手动输入');
    }
  };

  const readClipboard = async () => {
    if (joining || reading) return;
    soundEngine.playClick();
    const version = ++readVersion.current;
    setReading(true);
    setPasteError('');
    try {
      const text = await navigator.clipboard.readText();
      if (version === readVersion.current) fillInvite(text);
    } catch {
      if (version !== readVersion.current) return;
      setReading(false);
      setPasteError('无法读取剪贴板，请手动输入房号');
    }
  };

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      event.preventDefault();
      if (!joining) fillInvite(event.clipboardData?.getData('text/plain') ?? '');
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (joining || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if (/^[0-9]$/.test(event.key) || event.key === 'Backspace') {
        event.preventDefault();
        if (!event.repeat || event.key === 'Backspace') pressKey(event.key === 'Backspace' ? '退格' : event.key);
      } else if (event.key === 'Enter' && complete && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        if (!event.repeat) confirm();
      }
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  const warning = pasteError || error;
  const hint = complete ? '请核对房号，确认后加入' : '逐位输入 6 位房号后自动加入';
  return (
    <ModalShell title="加入好友房间" onClose={onClose} hideClose={joining} width={sideBySide ? 580 : 380}>
      <div style={{
        display: 'grid', alignItems: 'center',
        gridTemplateColumns: sideBySide ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)',
        gap: sideBySide ? '10px 18px' : 12,
      }}>
        <div style={{ display: 'grid', gap: 8, alignSelf: 'end' }}>
          <div role="group" aria-label={`房号 ${digits.split('').join(' ')}`} style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 5 }}>
            {Array.from({ length: 6 }).map((_, idx) => {
              const isFilled = Boolean(digits[idx]);
              const isActiveSlot = idx === digits.length && !joining;
              return (
                <div
                  key={idx}
                  style={{
                    position: 'relative',
                    height: 44,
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
                    fontSize: 22,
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
                        bottom: 5,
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
          <div role="status" style={{
            minHeight: 36, lineHeight: '18px', textAlign: 'center', fontSize: 13,
            overflowWrap: 'anywhere', color: warning && !joining && !reading ? '#ffb6a3' : '#fae8be',
          }}>
            {joining ? '正在加入房间，请稍候' : reading ? '正在读取剪贴板…' : warning || hint}
          </div>
        </div>
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 7,
          gridColumn: sideBySide ? 2 : 1, gridRow: sideBySide ? '1 / 3' : 'auto',
        }}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '清空', '0', '退格'].map(key => (
            <button
              key={key}
              type="button"
              disabled={joining || (key.length === 1 ? complete : !digits && !reading && !warning)}
              onClick={() => pressKey(key)}
              className="btn-wood-tile"
              style={{ height: 46, fontSize: key.length > 1 ? 14 : 20, touchAction: 'manipulation' }}
            >
              {key}
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9, alignSelf: 'start' }}>
          <button
            type="button"
            className="btn-wood"
            disabled={joining || reading}
            onClick={readClipboard}
            style={{ minHeight: 44, fontSize: 14 }}
          >
            {reading ? '读取中…' : '粘贴房号'}
          </button>
          <button
            type="button"
            disabled={joining || reading || !complete}
            onClick={confirm}
            className={complete && !joining && !reading ? 'btn-gold' : 'btn-wood'}
            style={{ minHeight: 44, fontSize: 14 }}
          >
            {joining ? '正在加入…' : error && complete ? '重新加入' : '确认加入'}
          </button>
        </div>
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
      className="settings-modal"
      title="系统与影音设置"
      subtitle={isCompactH ? undefined : '影音播报 · 3D 画面牌桌 · 对局与系统'}
      onClose={onClose}
      width={520}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 5 : 10 }}>
        {/* 3 Guofeng Jade Segmented Tabs (zero thousand-pixel scrolling wall!) */}
        <div
          className="settings-tabs"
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
                className="segmented-tab-btn"
                data-active={active ? 'true' : undefined}
                onClick={() => {
                  soundEngine.playClick();
                  setSettingsTab(id);
                }}
                style={{
                  padding: isCompactH ? '4px 6px' : '6px 6px',
                  minHeight: 36,
                  fontSize: 12,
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
          <div key="settings-audio" className="tab-panel-fade" style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 4 : 9 }}>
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
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: isCompactH ? 12 : 12.5, fontWeight: 700 }}>总静音开关</span>
                <span style={{ fontSize: 10.5, color: '#cbb78e' }}>关闭后会暂停背景音乐、音效和语音播报</span>
              </div>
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
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: isCompactH ? 12 : 12.5, fontWeight: 700, color: '#ffe594', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <VoiceIcon size={13} /> 出牌与吃碰胡语音
                  </span>
                  <span style={{ fontSize: 10.5, color: '#cbb78e' }}>包含局内语音消息，音量跟随音效音量并自动压低背景音乐</span>
                </div>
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
          <div key="settings-visual" className="tab-panel-fade" style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 5 : 8 }}>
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
              <div className="settings-theme-grid" style={{ display: 'grid', gridTemplateColumns: vp.width <= 380 ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))', gap: isCompactH ? 5 : 6 }}>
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
                        minHeight: 36,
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
                        decoding="async"
                        loading="lazy"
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
                        decoding="async"
                        loading="lazy"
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
              <div className="settings-engine-row" style={{ display: 'flex', flexDirection: vp.width <= 400 ? 'column' : 'row', alignItems: vp.width <= 400 ? 'flex-start' : 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4', whiteSpace: 'nowrap' }}>牌桌渲染引擎</span>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    type="button"
                    className={themePrefs.renderMode === '3d' ? 'btn-gold' : 'btn-wood'}
                    disabled={!detectWebGLSupport()}
                    style={{ padding: '4px 11px', fontSize: 11, minHeight: 34, whiteSpace: 'nowrap' }}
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
                    style={{ padding: '4px 11px', fontSize: 11, minHeight: 34, whiteSpace: 'nowrap' }}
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
                      style={{ padding: '4px 6px', minHeight: 34, fontSize: 10.5, whiteSpace: 'nowrap' }}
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
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 5, borderTop: '1px solid rgba(230,182,71,0.16)' }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#fff3c4' }}>精简动效（低配省电）</span>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: 3,
                      padding: 2,
                      borderRadius: 9,
                      background: 'rgba(12, 5, 3, 0.62)',
                      border: '1px solid rgba(236, 190, 82, 0.34)',
                      flexShrink: 0,
                    }}
                  >
                    {(
                      [
                        [false, '完整动效'],
                        [true, '精简省电'],
                      ] as const
                    ).map(([reducedVal, label]) => {
                      const active = themePrefs.reducedMotion === reducedVal;
                      return (
                        <button
                          key={label}
                          type="button"
                          className="segmented-tab-btn"
                          data-active={active ? 'true' : undefined}
                          onClick={() => {
                            soundEngine.playClick();
                            setThemePrefs({ reducedMotion: reducedVal });
                          }}
                          style={{
                            padding: '4px 10px',
                            minHeight: 34,
                            fontSize: 11,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: 对局与系统 */}
        {settingsTab === 'system' && (
          <div key="settings-system" className="tab-panel-fade" style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 4 : 9 }}>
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
                        fontVariantNumeric: 'tabular-nums',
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
                    decoding="async"
                    loading="lazy"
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
                <span style={{ fontSize: isCompactH ? 11.5 : 12.5, fontWeight: 700 }}>实名与联机时长</span>
                {realNameVerified ? (
                  <span style={{ fontSize: 11.5, color: '#6ee7b7', fontWeight: 700 }}>✓ 已登记</span>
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
                    查看状态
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
  const [status, setStatus] = useState<Awaited<ReturnType<typeof api.getComplianceStatus>> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    api.getComplianceStatus().then(result => {
      if (active) setStatus(result);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [attempt]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleGo = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (name.trim().length < 2) {
      setErr('请输入测试姓名');
      return;
    }
    if (!/^\d{17}[\dXx]$/.test(idCard.trim())) {
      setErr('请输入 18 位测试号码');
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

  if (status?.verificationAvailable !== true) {
    return (
      <ModalShell title="实名与联机时长" onClose={onClose} width={420}>
        <div role="status" style={{ textAlign: 'center', lineHeight: 1.8, padding: 12 }}>
          {failed ? (
            <>
              <p>暂时无法获取服务状态</p>
              <button className="btn-gold" onClick={() => setAttempt(value => value + 1)}>重试</button>
            </>
          ) : status ? (
            <>
              <p>{status.canPlayNow ? `今日联机体验剩余 ${status.remainingMinutesToday} 分钟` : status.restrictionReason || '当前无法联机'}</p>
              <p>实名认证服务暂未开放</p>
            </>
          ) : '正在查询联机时长…'}
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell title="测试登记" subtitle="仅用于开发测试，请使用虚构姓名和测试号码" onClose={onClose} width={420}>
      <form onSubmit={handleGo} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 2 }}>
          <img
            src="./art/ui_imperial_scroll_seal.webp"
            alt="御赐实名玉卷"
            draggable={false}
            decoding="async"
            loading="lazy"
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
          placeholder="测试姓名"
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
          placeholder="18位测试号码"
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
          {busy ? '核验中...' : '提交测试登记'}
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
    <ModalShell className="rules-modal" title="闲逸碰胡规则与番型" subtitle="起手、摸牌由其余三家各付，打出由出牌者包付" onClose={onClose} width={600}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5, lineHeight: 1.6, color: '#f3e5c8' }}>
        {/* 3 Segmented Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 5,
            position: 'sticky',
            top: 0,
            zIndex: 1,
            padding: 3,
            borderRadius: 11,
            background: '#21100b',
            border: '1px solid rgba(236, 190, 82, 0.34)',
          }}
        >
          {(
            [
              ['deck', '字牌与发牌'],
              ['actions', '局中算分'],
              ['hu', '胡牌番型'],
            ] as const
          ).map(([id, label]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                className="segmented-tab-btn"
                aria-pressed={active}
                data-active={active ? 'true' : undefined}
                onClick={(event) => {
                  soundEngine.playClick();
                  event.currentTarget.closest('[data-modal-scroll]')?.scrollTo(0, 0);
                  setTab(id);
                }}
                style={{
                  padding: '5px 6px',
                  minHeight: 34,
                  fontSize: 12,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {tab === 'deck' && (
          <div key="rules-deck" className="tab-panel-fade" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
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
                <div style={{ color: '#fde047', fontWeight: 800, marginBottom: 2 }}>80 张湖南字牌</div>
                小写「一~十」、大写「壹~拾」各 4 张。其中<strong style={{ color: '#fca5a5' }}>二、七、十 / 贰、柒、拾</strong>为朱砂红字，其余为墨黑字。
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : 'repeat(3, 1fr)', gap: 8 }}>
              {[
                ['4 人随机定庄与砌牌', '4人对局随机坐庄。庄家砌15张（最后1张不示众）、闲家各14张，留23张在墩上。起手坎每人2倍，起手提每人10倍。'],
                ['明暗展示规范', '发完牌后坎牌展于牌桌不示众、提牌三暗一明示众；暗偎不示众、臭偎两暗一明示众、跑牌四张全明、碰/吃全明。'],
                ['吃牌顺位', '手打的牌只有出牌者的下家能吃，过了就入河。牌墩明摸时，摸牌者优先吃，其次才轮到摸牌者的下家。胡、跑、碰等优先处理。'],
                ['过张与吃牌下比', '吃牌后手中不能留存吃的那张牌（须下比成组）；有机会吃/碰而未吃/碰为过张，过张后不能再吃、碰；过碰后又偎为臭偎。'],
                ['对、坎与提', '相同的两张为一对，起手三张为一坎，四张为一提。'],
                ['一句话', '同大小的连续三张，例如四五六。二七十和贰柒拾也算一句话。'],
                ['摸牌', '除偎牌外，摸出的牌先摆到桌面明示。无人接牌时，明摸牌落入摸牌者的牌河，手牌张数不变，下家继续摸。'],
                ['胡牌', '可以胡牌墩摸出并明示的牌，也可以胡其他人打出的牌。'],
              ].map(([t, d]) => (
                <div key={t} style={{ background: 'rgba(18, 6, 4, 0.56)', border: '1px solid rgba(230,182,71,0.24)', borderRadius: 9, padding: '8px 10px', contentVisibility: 'auto', containIntrinsicSize: 'auto 68px' }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#fde047', marginBottom: 3 }}>{t}</div>
                  <div style={{ fontSize: 11, color: '#e6d3ad' }}>{d}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'actions' && (
          <div key="rules-actions" className="tab-panel-fade">
            <ScoreTable kind="actions" />
            <RuleNotes entries={actionNotes} />
          </div>
        )}
        {tab === 'hu' && (
          <div key="rules-hu" className="tab-panel-fade">
            <ScoreTable kind="hu" />
            <RuleNotes entries={huNotes} />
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
      className="tactile-pill"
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
              decoding="async"
              loading="lazy"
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: isCompactH ? 4 : 6 }}>
              <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '74px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
                <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700, whiteSpace: 'nowrap' }}>对局局数</span>
                <div style={{ display: 'flex', gap: isCompactH ? 4 : 7, flexWrap: 'wrap', alignItems: 'center' }}>
                <OptionBtn active={cfg.rounds === 4} label="4局" onClick={() => setCfg({ ...cfg, rounds: 4 })} />
                <OptionBtn active={cfg.rounds === 8} label="8局" onClick={() => setCfg({ ...cfg, rounds: 8 })} />
                <OptionBtn active={cfg.rounds === 16} label="16局" onClick={() => setCfg({ ...cfg, rounds: 16 })} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '74px 1fr', alignItems: 'center', gap: isPortrait ? 3 : isCompactH ? 5 : 8 }}>
                <span style={{ fontSize: isCompactH ? 11 : 12, color: '#e6b647', fontWeight: 700, whiteSpace: 'nowrap' }}>醒牌玩法</span>
                <div style={{ display: 'flex', gap: isCompactH ? 4 : 7, flexWrap: 'wrap', alignItems: 'center' }}>
                <OptionBtn active={cfg.xingMode === 'none'} label="无醒(标准)" onClick={() => setCfg({ ...cfg, xingMode: 'none' })} />
                <OptionBtn active={cfg.xingMode === 'fan'} label="翻醒" onClick={() => setCfg({ ...cfg, xingMode: 'fan' })} />
                <OptionBtn active={cfg.xingMode === 'gen'} label="跟醒" onClick={() => setCfg({ ...cfg, xingMode: 'gen' })} />
                </div>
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
                {[0, 64, 128, 256].map((cap) => (
                  <OptionBtn
                    key={cap}
                    active={cfg.maxCap === cap}
                    label={cap === 0 ? '不封顶(标准)' : `${cap}分封顶`}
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
          decoding="async"
          loading="lazy"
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

const paoNote = ['碰后跑', '原先碰的是打出的牌，再跑由原出牌者付 12 倍。'] as const;
const actionNotes = [
  ['吃牌', '手打仅下家能吃。明摸先由摸牌者吃，再轮到下家。无人胡、跑、碰时，可组成同大小的顺子、二七十、贰柒拾或绞牌。吃后同牌须全部成组上桌。'],
  ['绞牌', '同点数的两大一小或两小一大，例如九九玖。'],
  ['碰与偎', '手中有一对，别人打出或摸出同牌可碰，三张明。自己摸到必须偎，三张暗。过碰后再偎为臭偎，两暗一明。'],
  ['跑与提', '已有坎或偎，别人打出或摸出同牌即跑，自己摸到则提。已碰再从牌墩摸到同牌也跑。跑四明，提三暗一明。'],
  paoNote,
  ['三大与四清', '已有两组碰、偎、坎或跑，再碰或偎为三大。已有三组，再碰或偎为四清。'],
] as const;

const huNotes = [
  ['五福胡', '四组碰、偎或坎后手余一对，报警后对子成胡为五福，已有牌组升级按跑胡或提胡结算。未报警算平胡。'],
  ['跑胡', '摸牌跑胡每人付 8 倍。打出或碰后跑胡由出牌者付 24 倍。'],
  ['小七对与双龙', '起手七对为小七对，出现两组四张相同的牌为双龙，均立即结束本局。'],
  ['天胡与地胡', '庄家起手胡为天胡，消龙消坎。闲家胡庄家打出的第一张为地胡，由庄家支付。'],
] as const;

function RuleNotes({ entries }: { entries: readonly (readonly [string, string])[] }) {
  return entries.map(([title, text]) => (
    <div key={title} style={{ marginTop: 7 }}>
      <strong style={{ color: '#f5cb5c', marginRight: 8 }}>{title}</strong>{text}
    </div>
  ));
}

const actionLabels: Record<keyof typeof ACTION_BASE_SCORES, string> = {
  OPENING_KAN: '起手坎', OPENING_TI: '起手提',
  PENG: '碰牌', SAO: '偎牌', PAO: '跑牌', TI: '提牌',
  PENG_SAN_DA: '碰三大', SAO_SAN_DA: '偎三大',
  PENG_SI_QING: '碰四清', SAO_SI_QING: '偎四清',
};
const huTypes = [
  'PING_HU', 'PENG_HU', 'SAO_HU', 'PAO_HU', 'TI_HU',
  'PENG_SAN_DA_HU', 'SAO_SAN_DA_HU', 'PENG_SI_QING_HU', 'SAO_SI_QING_HU',
  'DI_HU', 'TIAN_HU', 'QI_XIAO_DUI', 'SHUANG_LONG', 'WU_FU',
] as const;
const scoreRows = {
  actions: (Object.keys(actionLabels) as Array<keyof typeof actionLabels>).map(key => ({
    label: actionLabels[key], each: ACTION_BASE_SCORES[key], payer: ACTION_DISCARD_PACKAGE_SCORES[key],
  })),
  hu: huTypes.map(key => ({
    label: HU_TYPE_LABELS[key], each: key === 'DI_HU' ? undefined : HU_BASE_SCORES[key], payer: HU_DISCARD_PACKAGE_SCORES[key],
  })),
};

function ScoreTable({ kind }: { kind: keyof typeof scoreRows }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'center', fontSize: 12, lineHeight: '23px', fontVariantNumeric: 'tabular-nums' }}>
      <thead style={{ background: '#5a2817', color: '#ffe3a2' }}>
        <tr>
          <th scope="col">{kind === 'actions' ? '起手与局中' : '胡牌番型'}</th>
          <th scope="col">每家付</th>
          <th scope="col">出牌者付</th>
        </tr>
      </thead>
      <tbody>
        {scoreRows[kind].map(({ label, each, payer }, index) => (
          <tr key={label} style={{ background: index % 2 ? 'rgba(255,216,133,0.06)' : 'rgba(20,6,2,0.38)' }}>
            <th scope="row" style={{ fontWeight: 600 }}>{label}</th>
            <td style={{ color: each ? '#a7f3d0' : '#b59b81' }}>{each ? each + ' 倍' : '—'}</td>
            <td style={{ color: payer ? '#ffda80' : '#b59b81' }}>{payer ? payer + ' 倍' : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export const ScoringQuickModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const vp = useViewport();
  return (
    <ModalShell className="scoring-modal" title="闲逸碰胡 · 倍数速查" subtitle="起手、摸牌由其余三家各付，打出由出牌者包付" onClose={onClose} width={640}>
      <div style={{ color: '#fff0d3', fontSize: 12, lineHeight: 1.6 }}>
        <div style={{ display: 'grid', gridTemplateColumns: vp.width < 560 ? '1fr' : '1fr 1fr', gap: 12, alignItems: 'start' }}>
          <ScoreTable kind="actions" />
          <ScoreTable kind="hu" />
        </div>
        <RuleNotes entries={[paoNote, ...huNotes]} />
      </div>
    </ModalShell>
  );
};
