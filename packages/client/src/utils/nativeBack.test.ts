import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveNativeBack } from './nativeBack';

describe('原生返回键双按退出门控', () => {
  it('首次返回消费并显示提示，2 秒内第二次允许退出', () => {
    const first = resolveNativeBack(1000, 0);
    assert.deepEqual(first, { consumed: true, showHint: true, shouldExit: false, nextDeadline: 3000 });
    const second = resolveNativeBack(2500, first.nextDeadline);
    assert.deepEqual(second, { consumed: false, showHint: false, shouldExit: true, nextDeadline: 0 });
  });
});
