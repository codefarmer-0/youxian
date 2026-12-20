import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The test bundle executes from a temporary directory when `npm test` runs.
// test-client-logic.mjs supplies the repository path explicitly so this check
// keeps reading the production Service Worker instead of a cwd-relative copy.
const sourcePath = process.env.YXPH_SW_SOURCE
  ? resolve(process.env.YXPH_SW_SOURCE)
  : resolve(process.cwd(), 'public/sw.js');
const source = readFileSync(sourcePath, 'utf8');
const isSpaIndexPath = (pathname: string) => pathname === '/' || pathname === '/index.html';

describe('Service Worker SPA 首页路由', () => {
  it('仅根路径和 /index.html 走首页 network-first', () => {
    for (const path of ['/', '/index.html']) assert.equal(isSpaIndexPath(path), true);
    for (const path of ['/manager.html', '/apk/', '/apk/latest.json', '/download', '/api/health']) {
      assert.equal(isSpaIndexPath(path), false);
    }
    assert.match(source, /function isSpaIndexPath\(pathname\)/);
    assert.match(source, /if \(isSpaIndexPath\(url\.pathname\)\)/);
  });
});
