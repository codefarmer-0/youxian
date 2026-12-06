import React, { useEffect, useState } from 'react';
import {
  DEFAULT_APK_SERVER_URL,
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
  dense?: boolean;
}> = ({ compact = false, embedded = false, dense = false }) => {
  const isNative = isNativeCapacitorApp();
  const [expanded, setExpanded] = useState(!compact || Boolean(getCustomServerUrl()));
  const [urlInput, setUrlInput] = useState(() => getCustomServerUrl());
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => subscribeServerConfig((v) => setUrlInput(v)), []);

  const defaultLabel = isNative
    ? '默认官方服 (youxianserver.petsanything.com)'
    : '默认同源地址';

  const handleSave = () => {
    soundEngine.playClick();
    const saved = setCustomServerUrl(urlInput);
    setUrlInput(saved);
    setStatus({
      ok: true,
      text: saved
        ? `已保存联机地址：${saved}`
        : isNative
          ? `已恢复默认官方服 (${DEFAULT_APK_SERVER_URL})`
          : '已恢复默认同源地址',
    });
  };

  const handleReset = () => {
    soundEngine.playClick();
    resetCustomServerUrl();
    setUrlInput('');
    setStatus({
      ok: true,
      text: isNative
        ? `已恢复默认官方服 (${DEFAULT_APK_SERVER_URL})`
        : '已恢复默认（浏览器同源）',
    });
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 10.5, color: '#ccb994' }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
          联机服务器：{urlInput || defaultLabel}
        </span>
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            setExpanded(true);
          }}
          style={{ color: '#f5cb5c', fontWeight: 700, fontSize: 10.5, textDecoration: 'underline', flexShrink: 0 }}
        >
          自定义地址
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: dense ? 4 : 7,
        padding: embedded ? 0 : dense ? '5px 8px' : compact ? '7px 9px' : '8px 10px',
        borderRadius: embedded ? 0 : 9,
        background: embedded ? 'transparent' : 'rgba(18, 6, 4, 0.54)',
        border: embedded ? 'none' : '1px solid rgba(230,182,71,0.3)',
      }}
    >
      {!embedded ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: dense ? 11 : 11.5, fontWeight: 700, color: '#f5cb5c' }}>
            联机服务器地址 {isNative ? '(默认官方服 youxianserver.petsanything.com)' : '(留空默认同源)'}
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
          {isNative
            ? `留空默认连接官方服 ${DEFAULT_APK_SERVER_URL}`
            : '留空将默认连接当前浏览器同源服务器'}
        </div>
      )}

      <input
        type="text"
        value={urlInput}
        onChange={(e) => setUrlInput(e.target.value)}
        placeholder={
          isNative
            ? `默认 ${DEFAULT_APK_SERVER_URL}`
            : `例如 ${DEFAULT_APK_SERVER_URL}（留空默认同源）`
        }
        style={{
          height: dense ? 26 : 30,
          borderRadius: 7,
          border: '1px solid rgba(230,182,71,0.42)',
          background: 'rgba(0,0,0,0.45)',
          color: '#fff8ea',
          padding: '0 9px',
          fontSize: dense ? 11 : 11.5,
        }}
      />

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={handleSave}
          className="btn-gold"
          style={{ padding: dense ? '2px 9px' : '3px 10px', fontSize: 11 }}
        >
          保存地址
        </button>
        <button
          type="button"
          disabled={testing}
          onClick={handleTest}
          className="btn-jade"
          style={{ padding: dense ? '2px 9px' : '3px 10px', fontSize: 11 }}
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
