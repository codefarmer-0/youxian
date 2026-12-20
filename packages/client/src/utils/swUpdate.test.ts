import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { shouldShowServiceWorkerUpdate } from './swUpdate';

describe('PWA 更新胶囊显示门控', () => {
  it('打牌中延后，回大厅或登录页显示', () => {
    assert.equal(shouldShowServiceWorkerUpdate(true, false, 'playing'), false);
    assert.equal(shouldShowServiceWorkerUpdate(true, false, 'waiting'), true);
    assert.equal(shouldShowServiceWorkerUpdate(true, false, undefined), true);
  });

  it('原生 Capacitor 不显示 Web Service Worker 更新胶囊', () => {
    assert.equal(shouldShowServiceWorkerUpdate(true, true, 'waiting'), false);
    assert.equal(shouldShowServiceWorkerUpdate(false, false, 'waiting'), false);
  });
});
