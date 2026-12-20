# 攸县碰胡 Phase-2 Round 6/6 最终收官与发布封板任务单（2026-12-20）

- **基线提交**：`d53952f`（Phase-2 Round 5，v2.11.39 / Build 59，独立 UI 与 QA 双零缺陷全绿通过）
- **目标版本**：`v2.11.40 / Build 60`（Phase-2 六轮深度精修最终封板交付版）
- **演进范围**：`a51f835`（v2.11.34 / Build 54）→ `v2.11.40 / Build 60`
- **协作分工**：严格遵守仓库 `AGENTS.md`——主工程师完成最后两处微调、汇总发布说明并构建冻结签名 APK；指派独立资深 UI 工程师完成五视口 + 真 3D 终审实测；指派独立测试工程师在**源码、发布元数据与 APK 全部冻结之后**执行完整 `npm run typecheck`、`npm test`、`npm run build`、`npm run qa:games`（单机 900 + 四人联机 900 + Gold 12 + 重连 3），并持久化逐局证据至 `qa-baseline-20261220/final-qa/`。

---

## 一、最后两处微瑕清零

### 1.1 `packages/client/src/components/GameTableScreen.tsx:4841-4844` — `320x568` 焦点牌 `● 当前牌` 角标防擦边
- **背景**：Build 59 独立 UI 实测（`320x568_03_corner_badges.png`）发现，在 `320x568` 超窄竖屏且顶部 `横屏体验更佳` 横幅展开时，焦点牌上方的 `.spotlight-current-chip`（`● 当前牌`）轻微擦近右家 `南` 风位角标。
- **修复要求**：
  - 在超窄屏（`vp.width <= 340`）下隐藏 `.spotlight-current-chip`（仅当 `vp.width > 340` 时渲染，焦点牌本身已有发光光晕、来源底标与屏幕阅读器 `aria-label`），或紧凑居中确保其外框与右家 `南` 徽章保有充足净空（推荐 `{vp.width > 340 && (...)}` 简洁零碰撞）；
  - 通过 `320x568` 展开 `横屏体验更佳` 横幅的真实焦点牌态实测确认 0 擦边、0 重叠。

### 1.2 `packages/client/src/utils/audio.ts:185-195` — 清除 `handleVisibilityChange` 中重复的 4 行 BGM 停止逻辑
- **背景**：`stopAudioForBackground()`（`:208-220`）已完整执行 `this.bgmPausedByVisibility = true; this.stopAllBgm();`，`handleVisibilityChange()` 中 `:188-191` 存在重复调用。
- **修复要求**：删除 `:188-191` 重复的 4 行 `if (this.activeScene !== 'none' || ...)`，保留 `this.stopAudioForBackground()` 与 `AudioContext.suspend()`，确保行为完全一致且 `audioLifecycle.test.ts` 全绿通过。

---

## 二、Phase-2 六轮汇总发布说明与 Build 60 版本封板

1. **版本同步至 `v2.11.40 / Build 60`**：
   - `packages/client/android/app/build.gradle`（`versionName "2.11.40"`, `versionCode 60`）
   - `packages/client/src/services/updater.ts`（fallback `'2.11.40'` / `60`）
2. **构建签名 APK 并写入 Phase-2 汇总中文发布说明**：
   - 执行 `./scripts/build-apk.sh --version 2.11.40 --version-code 60` 并通过 `--notes` 写入精炼、面向玩家的 Phase-2 汇总中文更新日志，完整涵盖六轮核心升级：
     - 结算底栏与设置页窄屏零换行/零遮挡精修，全局唯一最新落河高亮与已见牌精准统计
     - AI 红黑胡门控、40× 双龙攻防（含金币场一致）与点炮/自摸听牌评分升级
     - Android 原生返回键/手势返回栈式闭窗与双按退出提示，切后台/最小化全音频静音
     - PWA `/index.html` 网络优先防旧缓存与非阻塞国风更新提醒胶囊
     - 服务端空闲等待房 TTL 自动清理、WebSocket 心跳与畸形帧限流加固
     - 3D 茶楼悬浮玉牌与 3D 牌桌余牌/状态胶囊构图精雕，低动效省电模式全覆盖
   - 确认 `releases/youxian-penghu.apk` 与 `/var/www/youxian-penghu-apk/youxian-penghu.apk`、`releases/SHA256SUMS.txt`、`releases/latest.json`、`releases/index.html` 的版本、发布说明与 SHA-256 完全一致。

---

## 三、冻结后终审 QA 与 UI 验收门禁（严格按 `AGENTS.md`）

1. **冻结原则**：上述全部源码、单测、版本元数据及 Build 60 签名 APK 完成后立即冻结，此后**不再修改任何源码或发布文件**。
2. **独立测试工程师执行冻结后完整 QA**：
   - `npm run typecheck`（exit 0）
   - `npm test`（shared + server + client 106/106 全部通过）
   - `npm run build`（exit 0）
   - `npm run qa:games`（**单机 900/900 + 四人联机 900/900 + Gold 12/12 + 重连 3/3**，exit 0）
   - 将 `QA-REPORT.md`、`STARTED_AT_UTC.txt`、`COMPLETED_AT_UTC.txt`、`LATEST_FINAL_FILE.txt`、`summary.json` 及 `offline/`、`online/`、`gold/`、`reconnect/` 持久化留存于 `qa-baseline-20261220/final-qa/phase2-round6-build60-<UTC>/`（确保 QA 完成时间戳严格晚于全部源码与 APK 修改时间）。
3. **独立资深 UI 工程师五视口 + 真 3D 终审实测**（`1440x900`, `1280x720`, `390x844`, `320x568`, `667x375`）：
   - 核验 0 `pageerror`、0 `console.error`、0 横纵向溢出、0 畸形圆按钮；
   - **必检 `320x568`（含 `横屏体验更佳` 展开）**：焦点牌态无 `.spotlight-current-chip` 擦碰右家 `南` 徽章，操作态 6 组碰撞均为 0；
   - 复核真 3D 大厅/牌桌无回归、`reducedMotion` 无报错。
4. **最终提交与推送**：
   - 确认 `git status` 干净，提交并推送至 `origin/main`，准备移交独立审计签收与线上发布。

---

## 四、Phase-2 六轮深度精修演进总览（`v2.11.34 / Build 54` → `v2.11.40 / Build 60`）

| 轮次 | 版本 / Build | 核心交付 |
| --- | --- | --- |
| Round 1 | `v2.11.35 / Build 55` | 结算 2 行零折行底栏与无模糊长按看桌、设置页 `320px` 适配与 `36x36` 关窗圆钮、全局唯一 `.discard-river-latest` 高亮、`seenTiles.ts` 提取 |
| Round 2 | `v2.11.36 / Build 56` | 修复对手吃/碰/跑/提/偎/暗坎 `seenTiles` 统计回归；AI 红黑胡门控、双龙防守与 `PING_HU` 拆对优化；听牌来源分离；设置动效胶囊 34px |
| Round 3 | `v2.11.37 / Build 57` | 修复 `ai.ts` `unseen===0` 短路与脱敏 `hasHiddenTripletRisk` 一致性、`tingHelper.ts` 纯点炮 `DIAN_PAO`；Android 原生返回键桥接与 `onDestroy` 权限清理；PWA 网络优先与更新提醒 |
| Round 4 | `v2.11.38 / Build 58` | 320px 窄竖屏侧家坎组+牌河水平并排防重叠、更新胶囊抬升避让 Dock、SW 路由收窄至 SPA 根路径、移除生产 AI 的 Gold 例外并校准夹金种子；服务端空闲等待房 TTL 与 `PING` 心跳限流解耦；3D 悬浮玉牌与余牌胶囊构图精修 |
| Round 5 | `v2.11.39 / Build 59` | 封堵 WS 畸形 JSON 限流绕过；切后台/最小化 APK 暂停全部报牌与语音聊天；SW 根路径单测；3D 状态胶囊抬升、390px 本家有坎组操作栏净空、320px 角标间隙、`reducedMotion` 全覆盖与建房弹窗触控高度 `>=34px` |
| Round 6 | `v2.11.40 / Build 60` | 清零 `320x568` `当前牌` 角标微擦边与 `audio.ts` 重复 BGM 停止；汇总 Phase-2 中文发布说明；完成最终冻结版 900+900+12+3 全绿封板交付 |
