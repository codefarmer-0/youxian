import React, { useState } from 'react';
import {
  applyWebUpdateReload,
  dismissUpdateForToday,
  formatFileSize,
  retryNativeInstallPendingApk,
  runNativeDownloadAndInstall,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from '../services/updater';
import { soundEngine } from '../utils/audio';
import { PackageUpdateIcon } from './GuofengIcons';

export const UpdateModal: React.FC<{
  info: UpdateCheckResult;
  onClose: () => void;
}> = ({ info, onClose }) => {
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
  const [phaseState, setPhaseState] = useState<'idle' | 'working' | 'permission' | 'done' | 'error'>('idle');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const remote = info.remote;
  const force = info.forceUpdate;

  const handleDismiss = () => {
    if (force || phaseState === 'working') return;
    soundEngine.playClick();
    if (remote?.versionCode) {
      dismissUpdateForToday(remote.versionCode);
    }
    onClose();
  };

  const handleStartUpdate = async () => {
    soundEngine.playClick();
    setStatusMsg(null);

    if (info.isNative && remote) {
      setPhaseState('working');
      setProgress({ phase: 'downloading', percent: 2 });
      const res = await runNativeDownloadAndInstall(remote, (ev) => {
        setProgress(ev);
      });
      if (res.status === 'installing') {
        setPhaseState('done');
        setProgress({ phase: 'installing', percent: 100 });
        setStatusMsg('SHA-256 校验通过，已为您拉起系统安装器！');
      } else if (res.status === 'permission_required') {
        setPhaseState('permission');
        setStatusMsg('请在系统设置中开启「允许来自此来源的未知应用」，返回游戏后点击【继续安装】即可完成更新。');
      } else {
        setPhaseState('error');
        setStatusMsg(res.error || '原生更新通道不可用，请点击下方浏览器下载 APK');
      }
      return;
    }

    // Browser / H5: if SW update ready -> reload, or trigger direct APK download
    if (info.webUpdateReady && (!remote || remote.versionCode <= info.currentVersionCode)) {
      await applyWebUpdateReload();
      return;
    }
    if (remote?.downloadUrl) {
      window.open(remote.downloadUrl, '_blank', 'noopener');
      setStatusMsg('已开始下载最新 Android APK 安装包');
    }
  };

  const handleRetryInstall = async () => {
    soundEngine.playClick();
    const res = await retryNativeInstallPendingApk();
    setStatusMsg(res.message);
    if (res.ok) setPhaseState('done');
  };

  return (
    <div className="modal-backdrop" onClick={force ? undefined : handleDismiss}>
      <div
        className="wood-panel animate-pop"
        style={{
          width: 'min(460px, 94vw)',
          maxHeight: '90dvh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Imperial Gold Header */}
        <div
          style={{
            padding: '11px 16px',
            background:
              'linear-gradient(95deg, #7f1010 0%, #c82424 45%, #b4620b 100%)',
            borderBottom: '2px solid #f8d468',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <PackageUpdateIcon size={24} />
            <div>
              <div
                className="gold-text"
                style={{ fontFamily: 'var(--font-serif)', fontSize: 20, fontWeight: 900, letterSpacing: 1.5 }}
              >
                发现新版本
              </div>
              <div style={{ fontSize: 11, color: '#fef08a' }}>
                v{info.currentVersion} (Build {info.currentVersionCode}) →{' '}
                <strong>
                  v{remote?.version || info.currentVersion} (Build {remote?.versionCode || info.currentVersionCode})
                </strong>
              </div>
            </div>
          </div>
          {force ? (
            <span
              style={{
                background: '#fef08a',
                color: '#7f1d1d',
                fontSize: 10.5,
                fontWeight: 900,
                padding: '2px 8px',
                borderRadius: 999,
              }}
            >
              重要必更
            </span>
          ) : (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="关闭"
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: 'rgba(0,0,0,0.45)',
                border: '1px solid #f5cb5c',
                color: '#fff3c4',
                fontSize: 15,
              }}
            >
              ✕
            </button>
          )}
        </div>

        {/* Body */}
        <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 11.5,
              color: '#e6d3ad',
              background: 'rgba(0,0,0,0.3)',
              padding: '6px 10px',
              borderRadius: 8,
            }}
          >
            <span>安装包大小：{formatFileSize(remote?.sizeBytes)}</span>
            {remote?.sha256 && <span>校验：{remote.sha256.slice(0, 12)}...</span>}
          </div>

          {/* Release notes */}
          <div
            style={{
              background: 'rgba(8, 46, 30, 0.5)',
              border: '1px solid rgba(52,211,153,0.35)',
              borderRadius: 10,
              padding: '9px 12px',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 800, color: '#6ee7b7', marginBottom: 4 }}>
              本次更新内容：
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: '#f3e5c8', lineHeight: 1.6 }}>
              {(remote?.releaseNotes && remote.releaseNotes.length > 0
                ? remote.releaseNotes
                : ['新增精美视觉与功能升级，推荐立即更新体验！']
              ).map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>

          {/* Real-time Native Download / Verify / Install Progress Bar */}
          {progress && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#fef08a', fontWeight: 700 }}>
                <span>
                  {progress.phase === 'downloading'
                    ? `正在下载安装包... ${Math.round(progress.percent)}%`
                    : progress.phase === 'verifying'
                      ? '正在执行 SHA-256 安全校验...'
                      : '正在拉起系统安装器...'}
                </span>
                <span>{Math.round(progress.percent)}%</span>
              </div>
              <div
                style={{
                  width: '100%',
                  height: 10,
                  borderRadius: 999,
                  background: 'rgba(0,0,0,0.5)',
                  border: '1px solid rgba(245,203,92,0.5)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.max(2, progress.percent))}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #dc2626 0%, #f59e0b 55%, #fef08a 100%)',
                    transition: 'width 0.16s ease',
                  }}
                />
              </div>
            </div>
          )}

          {statusMsg && (
            <div
              style={{
                fontSize: 12,
                color: phaseState === 'error' ? '#fecaca' : '#fef08a',
                background:
                  phaseState === 'error' ? 'rgba(185,28,28,0.35)' : 'rgba(180,115,22,0.28)',
                border:
                  phaseState === 'error'
                    ? '1px solid rgba(248,113,113,0.5)'
                    : '1px solid rgba(253,224,71,0.5)',
                borderRadius: 8,
                padding: '7px 10px',
                lineHeight: 1.5,
              }}
            >
              {statusMsg}
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div
          style={{
            padding: '10px 16px',
            borderTop: '1px solid rgba(230,182,71,0.28)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          {!force && (
            <button
              type="button"
              disabled={phaseState === 'working'}
              onClick={handleDismiss}
              className="btn-wood"
              style={{ padding: '8px 18px', fontSize: 13, minHeight: 36 }}
            >
              暂不更新
            </button>
          )}
          {info.webUpdateReady && !info.isNative && (
            <button
              type="button"
              onClick={() => applyWebUpdateReload()}
              className="btn-jade"
              style={{ padding: '8px 18px', fontSize: 13, minHeight: 36 }}
            >
              刷新 Web 新版
            </button>
          )}
          {phaseState === 'permission' ? (
            <button
              type="button"
              onClick={handleRetryInstall}
              className="btn-gold animate-pulse-gold"
              style={{ padding: '8px 24px', fontSize: 13.5, minHeight: 36 }}
            >
              继续安装
            </button>
          ) : (
            <button
              type="button"
              disabled={phaseState === 'working'}
              onClick={handleStartUpdate}
              className="btn-gold animate-pulse-gold"
              style={{ padding: '8px 24px', fontSize: 13.5, minHeight: 36 }}
            >
              {phaseState === 'working'
                ? '更新中...'
                : info.isNative
                  ? '立即下载并安装'
                  : '下载最新 Android APK'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
