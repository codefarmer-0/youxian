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
import { ModalShell } from './ModalShell';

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
    <ModalShell
      title="发现新版本"
      subtitle={`湘韵茶楼焕新升级 · v${remote?.version || info.currentVersion}${force ? '（重要必更）' : ''}`}
      onClose={handleDismiss}
      hideClose={force}
      width={460}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          {!force && (
            <button
              type="button"
              disabled={phaseState === 'working'}
              onClick={handleDismiss}
              className="btn-wood"
              style={{ padding: '7px 16px', fontSize: 12.5 }}
            >
              暂不更新
            </button>
          )}
          {phaseState === 'permission' && (
            <button
              type="button"
              onClick={handleRetryInstall}
              className="btn-jade"
              style={{ padding: '7px 18px', fontSize: 13 }}
            >
              已授权，继续安装
            </button>
          )}
          {phaseState === 'error' && remote?.downloadUrl && (
            <button
              type="button"
              onClick={() => window.open(remote.downloadUrl, '_blank', 'noopener')}
              className="btn-wood"
              style={{ padding: '7px 16px', fontSize: 12.5 }}
            >
              浏览器下载 APK
            </button>
          )}
          <button
            type="button"
            disabled={phaseState === 'working'}
            onClick={handleStartUpdate}
            className="btn-gold"
            style={{ padding: '7px 24px', fontSize: 13.5 }}
          >
            {phaseState === 'working'
              ? '更新中...'
              : info.isNative
                ? '立即更新'
                : info.webUpdateReady && (!remote || remote.versionCode <= info.currentVersionCode)
                  ? '立即刷新体验'
                  : '下载最新 APK'}
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* Version Banner Card */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            background: 'linear-gradient(95deg, rgba(145, 24, 20, 0.36), rgba(168, 98, 16, 0.28))',
            border: '1px solid rgba(245, 203, 92, 0.45)',
            borderRadius: 10,
            padding: '8px 12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img
              src="./art/ui_imperial_scroll_seal.webp"
              alt="版本更新锦卷"
              draggable={false}
              decoding="async"
              loading="lazy"
              style={{
                height: 46,
                width: 'auto',
                objectFit: 'contain',
                flexShrink: 0,
                filter: 'drop-shadow(0 3px 7px rgba(0, 0, 0, 0.65))',
              }}
            />
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 900, color: '#fef08a' }}>
                v{info.currentVersion} → v{remote?.version || info.currentVersion}
              </div>
              <div style={{ fontSize: 10.5, color: '#e6d3ad' }}>
                安装包大小：{formatFileSize(remote?.sizeBytes)}
              </div>
            </div>
          </div>
          {force && (
            <span
              style={{
                background: 'linear-gradient(180deg, #fde047, #d97706)',
                color: '#450a0a',
                fontSize: 10,
                fontWeight: 900,
                padding: '2px 9px',
                borderRadius: 999,
              }}
            >
              重要必更
            </span>
          )}
        </div>

        {/* Release notes */}
        <div
          style={{
            background: 'rgba(8, 46, 30, 0.48)',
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
                  width: '100%',
                  height: '100%',
                  background: 'linear-gradient(90deg, #dc2626 0%, #f59e0b 55%, #fef08a 100%)',
                  transformOrigin: 'left center',
                  transform: `scaleX(${Math.min(1, Math.max(0.02, progress.percent / 100))})`,
                  transition: 'transform 0.16s ease-out',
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

        {/* Quiet Technical Footnote (Build & SHA-256) */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            fontSize: 10,
            color: 'rgba(203, 183, 142, 0.72)',
            paddingTop: 2,
          }}
        >
          <span>
            Build {info.currentVersionCode} → Build {remote?.versionCode || info.currentVersionCode}
          </span>
          {remote?.sha256 && <span>SHA-256: {remote.sha256.slice(0, 12)}...</span>}
        </div>
      </div>
    </ModalShell>
  );
};
