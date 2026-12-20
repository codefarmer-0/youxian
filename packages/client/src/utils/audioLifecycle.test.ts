import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stopVoiceElementForVisibility } from './audio';
import { stopVoicePlaybackOnVisibility } from './voiceRecorder';

describe('后台音频生命周期', () => {
  it('hidden 时立即暂停并清空当前报牌音频元素', () => {
    const calls: string[] = [];
    const el = {
      pause: () => calls.push('pause'),
      removeAttribute: (name: string) => calls.push(`remove:${name}`),
      load: () => calls.push('load'),
    };
    stopVoiceElementForVisibility(el);
    assert.deepEqual(calls, ['pause', 'remove:src', 'load']);
    stopVoiceElementForVisibility(null);
    assert.deepEqual(calls, ['pause', 'remove:src', 'load']);
  });

  it('hidden 时停止语音聊天播放队列，恢复前不触发停止', () => {
    let stopped = 0;
    const queue = { stopAll: () => { stopped += 1; } };
    stopVoicePlaybackOnVisibility(queue, false);
    assert.equal(stopped, 0);
    stopVoicePlaybackOnVisibility(queue, true);
    assert.equal(stopped, 1);
  });
});
