# 攸县碰胡 Phase-2 Round 5/6 深度精修任务单（2026-12-20）

- **基线提交**：`10515d0`（Phase-2 Round 4，v2.11.38 / Build 58）
- **目标版本**：`v2.11.39 / Build 59`
- **本轮主线**：WebSocket 畸形帧限流封堵 + 切后台/最小化全音频静音生命周期 + SW 路由回归单测 + 3D/窄竖屏最后一毫米视觉精修 + 动效/建房弹窗体检
- **协作分工**：严格遵守仓库 `AGENTS.md`——主工程师负责修复、构建与集成；指派独立资深 UI 工程师做五视口 + 真 3D 实测并直接精修；指派独立测试工程师在**源码与 APK 全部冻结之后**执行 `npm run typecheck`、`npm test`、`npm run build`、`npm run qa:games`（单机 900 + 四人联机 900 + Gold 12 + 重连 3），并将 `summary.json` 及逐局目录持久化留存于 `qa-baseline-20261220/final-qa/`。

---

## 一、[服务端安全加固] WebSocket 畸形 JSON 限流封堵（`packages/server/src/game/wsServer.ts`）

- **根因**：Round 4 将 `wsLimiter.allow` 下移至 `JSON.parse` 之后（`wsServer.ts:132-164`），使得非法 JSON（`catch` 分支 `:136-139`）与非对象 JSON（如 `[]` / `123`，`:140-147`）**绕过了限流器**，恶意客户端可无限洪泛畸形帧触发无上限 `INVALID_JSON` 回包。
- **修复要求**：
  - 将 `const rateKey = entry.userId ?? req.socket.remoteAddress ?? 'anon';` 提至 `ws.on('message')` 顶部；
  - 在 `JSON.parse` 失败的 `catch` 分支与非对象 JSON 校验分支中，**回复 `INVALID_JSON` 之前先检查 `wsLimiter.allow(\`ws:${rateKey}\`)`**：超限时返回 `RATE_LIMITED`（或静默丢弃），绝不允许无限制回包；
  - 正常合法的 `PING` 帧继续走独立的 `pingLimiter`，不占用 `wsLimiter` 业务配额；
- **必补单测（`packages/server/src/server.test.ts`）**：
  1. 连续发送畸形 JSON 帧（如 `"{"`、`"[]"`) 打满限流窗口，断言触发 `RATE_LIMITED`（而非无限收到 `INVALID_JSON`）；
  2. 在 `wsLimiter` 已被业务消息打满并收到 `RATE_LIMITED` **之后**，立即发送 `PING`，断言仍能正常收到 `PONG`。

---

## 二、[音频 / 移动生命周期] 切后台与最小化 APK 停止全部语音（`audio.ts`、`voiceRecorder.ts`）

- **根因**：`SoundEngine.handleVisibilityChange()`（`packages/client/src/utils/audio.ts:171-180`）在 `document.hidden === true` 时只停止 BGM 并挂起 `AudioContext`，未暂停正在播报的 `this.currentVoiceEl`（`HTMLAudioElement` 报牌/快捷语）；同时 `voicePlaybackQueue`（`packages/client/src/utils/voiceRecorder.ts:272`）仅在录音器监听 `visibilitychange`，未在切后台时停止正在播放的语音聊天队列。
- **修复要求**：
  - 在 `audio.ts` 的 `handleVisibilityChange()` 中，当 `document.hidden` 为真时，立即暂停并清理 `this.currentVoiceEl`（`pause()`、清空 `src`、置 `null`）；
  - 在 `voiceRecorder.ts` 的 `VoicePlaybackQueue` 挂载 `document` `visibilitychange` 监听（或提供显式清理钩子并在 `audio.ts` / `App.tsx` 联动），当 `document.hidden` 为真时调用 `this.stopAll()`，确保切后台或最小化 Android APK 时 BGM、音效、报牌语音、玩家语音聊天 100% 静音不泄漏；
  - 补充客户端单测验证 `hidden` 触发时语音元素与播放队列立即停止。

---

## 三、[PWA 回归守护] Service Worker SPA 根路径路由单测

- **目标**：为 `packages/client/public/sw.js:76-82` 的 SPA 首页网络优先路由补上自动化单测，纳入 `scripts/test-client-logic.mjs`（随 `npm test` 自动执行）：
  - 明确验证 `'/'` 与 `'/index.html'` 命中 SPA network-first `/index.html` 缓存策略；
  - 明确验证 `'/manager.html'`、`'/apk/'`、`'/apk/latest.json'`、`'/download'`、`'/api/health'` 均**不**命中 `/index.html` 缓存写入，防止未来迭代再次误污染游戏首页缓存。
  - 可将 `sw.js` 的路径判定保持简洁一致并直接由测试读取/校验 `public/sw.js` 中的规则逻辑，避免生产与测试逻辑漂移。

---

## 四、[3D 与窄竖屏精准微调 + 动效/建房弹窗体检]

### 4.1 3D 牌桌状态胶囊抬升（`packages/client/src/components/GameTableScreen.tsx:6015-6038`）
- **背景**：Build 58 3D 实测（`1440x900_05_table_3d_deck.png`）显示，真 3D 手牌模式（`isHand3D`）下的状态提示胶囊（如 `下家摸牌 · 无人接牌则入河` / `轮到您出牌`）位置为 `bottom: (vp.isUltraShort ? 116 : vp.isShortLandscape ? 126 : 188) + tallColBoost`，会压住 3D 手牌上排（如 `九 伍`）。
- **修复要求**：将常规桌面/平板 3D 手牌状态胶囊的基准高度抬升约 36–42px（结合 `1440x900` 与 `1280x720` 真 3D 截图实测确认，例如 `188 -> 228` 或按视口高度平滑适配），使其稳稳悬浮于 3D 手牌上方开阔绿绒区，既不压 3D 手牌，也不撞 `table-3d-deck-count`（`余 N`）。

### 4.2 `390x844` 竖屏操作栏与本家坎组净空（`packages/client/src/components/GameTableScreen.tsx:3091-3094`）
- **背景**：Build 58 `390x844_02_side_meld_river.png` 实测显示，当本家已有明面 `碰`/`吃` 坎组时，`.game-action-dock` 的 `过` 圆钮下缘轻擦（~4px）本家坎组顶端。
- **修复要求**：在竖屏且本家存在明坎/明吃（或竖屏操作栏基准）时，将 `actionBottom` 温和抬升约 `10–14px`（例如 `vp.isNarrowPortrait ? (selfSeat.melds.length > 0 ? 22 : 12) : 0`，同时确保 `320x568` 依然与左/右家及牌河保持 0 碰撞），让 `过`/`吃`/`碰` 与本家坎组之间保有清晰净空。

### 4.3 `320x568` 竖屏角标微间隙（`packages/client/src/components/GameTableScreen.tsx:226-265, 4660-5005`）
- **背景**：Build 58 `320x568_02_side_meld_river.png` 实测显示，在顶部 `横屏体验更佳` 提示条展开时，左家 `坎` 标签与本家 `东` 角标、顶家 `坎` 标签与右家 `南` 角标仅余 ~3px 贴近。
- **修复要求**：在超窄竖屏（`vp.width <= 340`）下为对手 `MeldCluster` 传入更紧凑的竖向堆叠步长（`stepY` 缩减约 2px，或轻收侧家上边距 3–4px），让左家 `坎` 与本家 `东`、顶家 `坎` 与右家 `南` 在 `横屏体验更佳` 展开状态下也拥有干净透亮的间距。

### 4.4 动效与联机弹窗体检（`WinCelebration3D.tsx`、`ClimaxEventBanner.tsx`、`Modals.tsx`）
- 核查 `packages/client/src/components/WinCelebration3D.tsx` 与 `ClimaxEventBanner.tsx`：确保完整尊重 `reducedMotion`（低动效/省电模式下降级为轻量静止/淡入且无多余粒子/RAF），且组件卸载时 100% 清理所有 `setTimeout` / `requestAnimationFrame` 无内存或状态泄漏；
- 核查 `CreateRoomModal` 与 `JoinRoomModal`（`packages/client/src/components/Modals.tsx`）在 `320x568` 与 `390x844` 上的所有可交互按钮/选项高度均 `>= 34px`、无文字裁切与横向溢出（如有不足直接修正）。

---

## 五、发布同步与冻结后完整 QA 验收（严格按 `AGENTS.md`）

1. **版本同步与 APK 构建（在冻结前完成）**：
   - 将版本统一升至 **`v2.11.39 / Build 59`**：
     - `packages/client/android/app/build.gradle`（`versionName "2.11.39"`, `versionCode 59`）
     - `packages/client/src/services/updater.ts`（fallback `'2.11.39'` / `59`）
   - 运行 `./scripts/build-apk.sh --version 2.11.39 --version-code 59 --notes 'Phase-2 Round 5 安全与音视频生命周期加固' --notes 'WS 畸形帧限流封堵与切后台语音静音' --notes '3D 状态栏抬升与竖屏操作栏/角标净空精修'`（确保 `releases/latest.json`、`releases/SHA256SUMS.txt`、`releases/index.html`、`releases/youxian-penghu.apk` 与 `/var/www/youxian-penghu-apk/youxian-penghu.apk` SHA-256 与版本元数据完全一致）。
2. **源码与 APK 全部冻结后，由独立测试代理运行完整 QA**：
   - `npm run typecheck`（exit 0）
   - `npm test`（shared + server + client 全部通过，含本轮新增的 WS 畸形帧限流/饱和 PING、后台语音暂停、SW 路由规则单测）
   - `npm run build`（exit 0）
   - `npm run qa:games`（**单机 900/900 + 四人联机 900/900 + Gold 12/12 + 重连 3/3**，exit 0）
   - **持久化证据**：将 `QA-REPORT.md`、`STARTED_AT_UTC.txt`、`COMPLETED_AT_UTC.txt`、`LATEST_FINAL_FILE.txt`、`summary.json` 以及 `offline/`、`online/`、`gold/`、`reconnect/` 留存于 `qa-baseline-20261220/final-qa/phase2-round5-build59-<UTC>/`（确保 QA 完成时间严格晚于全部源码与 APK 修改时间）。
3. **独立资深 UI 工程师五视口 + 3D 实测**（`1440x900`, `1280x720`, `390x844`, `320x568`, `667x375`）：
   - 核验 0 `pageerror`、0 `console.error`、0 横纵向溢出、0 畸形圆按钮；
   - **必检 `1440x900` 与 `1280x720` 真 3D 牌桌**：状态胶囊悬浮在 3D 手牌上方开阔区，不压 3D 手牌、不撞 `余 N`；
   - **必检 `390x844` 本家有坎组 + 真实操作栏**：`过`/`吃`/`碰` 与本家坎组顶端留有清晰净空；
   - **必检 `320x568`（含 `横屏体验更佳` 横幅展开）**：左家 `坎` 与本家 `东`、顶家 `坎` 与右家 `南` 有干净间距，且操作态 6 组碰撞均为 0；
   - **必检 `CreateRoomModal` / `JoinRoomModal`** 在 `320x568` / `390x844` 触控高度 `>= 34px`、0 溢出。
4. **收尾提交**：
   - 核对 `git status` 干净，提交并推送至 `origin/main`。
