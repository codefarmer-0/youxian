import React, { useEffect, useState } from 'react';
import {
  getCustomServerUrl,
  isNativeCapacitorApp,
  resetCustomServerUrl,
  setCustomServerUrl,
  subscribeServerConfig,
  testServerConnection,
} from '../services/serverConfig';
import { soundEngine } from '../utils/audio';

export const ServerConfigControl: React.FC<{
  compact?: boolean;
  embedded?: boolean;
}> = ({ compact = false, embedded = false }) => {
  const [expanded, setExpanded] = useState(!compact || isNativeCapacitorApp() || Boolean(getCustomServerUrl()));
  const [urlInput, setUrlInput] = useState(() => getCustomServerUrl());
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => subscribeServerConfig((v) => setUrlInput(v)), []);

  const handleSave = () => {
    soundEngine.playClick();
    const saved = setCustomServerUrl(urlInput);
    setUrlInput(saved);
    setStatus({
      ok: true,
      text: saved ? `已保存联机地址：${saved}` : '已恢复默认同源地址',
    });
  };

  const handleReset = () => {
    soundEngine.playClick();
    resetCustomServerUrl();
    setUrlInput('');
    setStatus({ ok: true, text: '已恢复默认（浏览器同源）' });
  };

  const handleTest = async () => {
    soundEngine.playClick();
    setTesting(true);
    setStatus(null);
    const saved = setCustomServerUrl(urlInput);
    setUrlInput(saved);
    const res = await testServerConnection(saved);
    setStatus({ ok: res.ok, text: res.message });
    setTesting(false);
  };

  if (compact && !expanded) {
    return (
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10.5, color: '#ccb994' }}>
        <span>联机服务器：{urlInput || '默认同源地址'}</span>
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            setExpanded(true);
          }}
          style={{ color: '#f5cb5c', fontWeight: 700, fontSize: 10.5, textDecoration: 'underline' }}
        >
          配置地址 / APK联机
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: embedded ? 0 : compact ? '7px 9px' : '8px 10px',
        borderRadius: embedded ? 0 : 9,
        background: embedded ? 'transparent' : 'rgba(0,0,0,0.32)',
        border: embedded ? 'none' : '1px solid rgba(230,182,71,0.3)',
      }}
    >
      {!embedded ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#f5cb5c' }}>
            联机服务器地址 {isNativeCapacitorApp() ? '(APK 必填联机后端)' : '(留空默认同源)'}
          </span>
          {compact && (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              style={{ fontSize: 10.5, color: '#cbb78e' }}
            >
              收起
            </button>
          )}
        </div>
      ) : (
        <div style={{ fontSize: 11, color: '#d7c094' }}>
          {isNativeCapacitorApp()
            ? 'APK 客户端请输入可访问的联机后端地址'
            : '留空将默认连接当前浏览器同源服务器'}
        </div>
      )}

      <input
        type="text"
        value={urlInput}
        onChange={(e) => setUrlInput(e.target.value)}
        placeholder="例如 http://192.168.1.10:3100（留空默认同源）"
        style={{
          height: 30,
          borderRadius: 7,
          border: '1px solid rgba(230,182,71,0.42)',
          background: 'rgba(0,0,0,0.45)',
          color: '#fff8ea',
          padding: '0 9px',
          fontSize: 11.5,
        }}
      />

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={handleSave}
          className="btn-gold"
          style={{ padding: '3px 10px', fontSize: 11 }}
        >
          保存地址
        </button>
        <button
          type="button"
          disabled={testing}
          onClick={handleTest}
          className="btn-jade"
          style={{ padding: '3px 10px', fontSize: 11 }}
        >
          {testing ? '测试中...' : '测试连接'}
        </button>
        <button
          type="button"
          onClick={handleReset}
          className="btn-wood"
          style={{ padding: '3px 10px', fontSize: 11 }}
        >
          恢复默认
        </button>
      </div>

      {status && (
        <div style={{ fontSize: 11, color: status.ok ? '#86efac' : '#fca5a5' }}>
          {status.ok ? '✓ ' : '✕ '}
          {status.text}
        </div>
      )}
    </div>
  );
};
