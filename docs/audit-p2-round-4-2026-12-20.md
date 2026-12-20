# 攸县碰胡 Phase-2 Round 4/6 深度精修任务单（2026-12-20）

- **基线提交**：`177b81f`（Phase-2 Round 3，v2.11.37 / Build 57）
- **目标版本**：`v2.11.38 / Build 58`
- **本轮主线**：清零 P2-Round 3 审计发现的 4 项遗留细节 + 服务端抗泄漏与心跳限流加固 + 3D 场景构图精修
- **协作分工**：严格遵守仓库 `AGENTS.md`——主工程师负责修复、构建与集成；指派独立资深 UI 工程师做五视口 + 真 3D 实测并直接精修；指派独立测试工程师在**源码与 APK 全部冻结之后**执行 `npm run typecheck`、`npm test`、`npm run build`、`npm run qa:games`（单机 900 + 四人联机 900 + Gold 12 + 重连 3），并将 `summary.json` 及逐局目录持久化留存于 `qa-baseline-20261220/final-qa/`。

---

## 一、[必修 P2-Round 3 遗留清零] 4 项精准修复

### 1.1 `packages/client/src/components/GameTableScreen.tsx:4655-4695, 4965-5005` — 320px 窄竖屏侧家坎组 + 牌河改为水平并排
- **根因**：Round 3 在 `compactSidePortrait` 下保持了 `flexDirection: 'column'` 并增加垂直间距，导致 `320x568` 实测（`320x568_04_action_river.png`）中左家同时拥有 3 张 `碰/吃` 坎组和弃牌河时，河牌 `叁(打)` 被向下推并直接压住本家头像与 `东` 角标。
- **修复要求**：
  - 在窄竖屏（`vp.isNarrowPortrait`）下，将左/右家 `MeldCluster` 与 `DiscardStrip` 外层容器改为**水平并排**（与 `vp.height <= 420` 统一走 `sideMeldRow = vp.height <= 420 || vp.isNarrowPortrait`）：
    - 左家：`flexDirection: 'row'`，`alignItems: 'flex-start'`（坎组靠左、牌河靠内侧，中间放竖向细分割线 `{ width: 1, height: 42 }`）；
    - 右家：`flexDirection: 'row-reverse'`，`alignItems: 'flex-start'`（坎组靠右、牌河靠内侧，同样竖向细分割线）；
    - `DiscardStrip` 开启 `compactSide={sideMeldRow}`、`maxShow={sideMeldRow ? 6 : 8}`，节省约 60px 纵向高度，从几何上彻底杜绝侧家牌河触碰本家头像或 `东` 徽章；
    - 同时确保不遮挡中央底牌/聚焦牌区，并经 `320x568` 有坎组 + 有牌河 + 有真实操作栏截图实测验证 0 重叠。

### 1.2 `packages/client/src/App.tsx:2426` — 抬升大厅 `发现新版本` 胶囊至 Dock 安全区上方
- **根因**：当前 `bottom: activeTable ? 86 : 18` 在大厅（`activeTable === null`）将 `swUpdateNotice` 固定在 `bottom: 18`，直接压住底部 Dock 图标。
- **修复要求**：改为 `bottom: activeTable ? 86 : 84`（与 `backExitHint` 的 `bottom: 84` 对齐），确保在 `320x568` 与 `390x844` 大厅界面上清晰悬浮于底部 Dock 上方、无遮挡、无横向溢出。

### 1.3 `packages/client/public/sw.js:56-81` — 收窄网络优先缓存路径至 SPA 入口，禁止覆盖 `/index.html`
- **根因**：当前 `if (request.mode === 'navigate' || path === '/index.html')` 会拦截所有同源 HTML 导航（含 `/manager.html`、`/apk/`、`/download` 等）并全部 `cache.put('/index.html', response.clone())`，导致访问后台管理页或 APK 下载页后直接污染游戏首页缓存。
- **修复要求**：
  - 仅当目标路径本身是 SPA 首页（`url.pathname === '/' || url.pathname === '/index.html'`，即规范化后 `path === '/index.html'`）时，才走 `serveIndexNetworkFirst(request)` 并写入 `'/index.html'` 缓存；
  - 对 `/manager.html`、`/apk/*` 等非游戏 SPA 页面放行直连网络，绝不写入 `'/index.html'` 缓存；
  - 补充或扩展客户端单元测试验证该路径边界（例如提取纯路径判断或直接测试 SW 路由规则）。

### 1.4 `packages/shared/src/ai.ts:850-930` & `scripts/qa/gold.mjs` — 修复 `unseen === 0` 分支穿透并移除生产 AI 的 `GOLD` 例外
- **根因**：
  1. `ai.ts:876-883` 当 `openMeldUpgradeRisk === true`（此时 `unseen === 0`）跳过早退后，因未命中 `unseen === 1` 与 `unseen === 2`，穿透进入 `else`（`// 3+ 张未见（生张）`）错误叠加 `+26..+45`，且在 `:922` 再次对 `openDoubleDragonCodes` 叠加 `+72` 造成重复计分；
  2. `ai.ts:855-857` 为了兼容 `scripts/qa/gold.mjs:126` 固定种子的 Round 1 夹金断言而在**生产 AI** 中加入了 `ctx.config.roomMode !== 'GOLD'` 例外，削弱了真实金币场的 HARD AI 双龙防守。
- **修复要求**：
  - 将 `ai.ts:880` 的 `else` 改为 `else if (unseen >= 3)`；
  - 消除 `:872` 与 `:922` 对同一 `opp.openDoubleDragonCodes.has(code)` 在 `unseen === 0` 下的重复加分（保持清晰、单次高危加权，如 `openUpgradeRisk` 时 `+180`，非双龙公开升级时 `+28`）；
  - 移除 `ai.ts:855-857` 的 `ctx.config.roomMode !== 'GOLD'` 生产例外，让金币场真实 HARD AI 同样具备完整的 40× 双龙防守；
  - 调整 `scripts/qa/gold.mjs` 中测试账号初始金币或固定种子配置，使 Gold 12/12 稳定、真实地覆盖首局触底夹金与重连核账断言（绝不削弱生产 AI 或弱化断言本身）。

---

## 二、[P2-Round 4 核心 #1] 服务端抗泄漏与心跳限流加固

### 2.1 空闲等待房 TTL 自动清理（`packages/server/src/config.ts`、`packages/server/src/game/roomManager.ts`）
- **问题**：若房主创建房间后保持连接但长期处于 `WAITING` 不开局，房间与 `rooms` / `roomCodeToId` / `userToRoom` 映射会无限期驻留内存。
- **修复要求**：
  - 在 `ServerConfig`（`packages/server/src/config.ts`）新增可配置项 `waitingRoomIdleTtlMs`（环境变量 `WAITING_ROOM_IDLE_TTL_MS`，默认 `30 * 60 * 1000` 即 30 分钟；支持测试时传入极短值如 `50ms`）；
  - 在 `InternalRoom` 记录 `lastActivityAt`（建房、入座、准备、切换 AI、聊天、开局等有效操作刷新）；
  - 在 `RoomManager` 维护一个轻量级定时巡检（或可显式触发的 `sweepIdleWaitingRooms(now?)` + 定时 `setInterval`，并确保在 `close()`/`shutdown()` 中 `clearInterval` 且使用 `.unref?.()` 防止阻塞进程退出或单测挂起）：
    - 仅针对 `phase === 'WAITING'` 且 `now - room.lastActivityAt >= config.waitingRoomIdleTtlMs` 的房间执行温和解散：向房内在线连接发送明确通知（如 `ROOM_DISSOLVED` / 系统提示「房间长时间未开局，已自动解散」），清理所有定时器与 `rooms` / `roomCodeToId` / `userToRoom` 映射（等待态尚未扣费，绝不错误退费或扣费）。

### 2.2 `PING` 心跳与牌局操作限流解耦（`packages/server/src/game/wsServer.ts:126-156`）
- **问题**：当前 `wsServer.ts:128` 在解析 JSON 之前统一消耗 `wsLimiter`，导致保活 `PING` 会占用操作配额，或在高频抢碰/吃/胡突发期间被误判 `RATE_LIMITED` 甚至触发假掉线。
- **修复要求**：
  - 先进行安全大小/JSON 解析（先防超大包/恶意非 JSON），识别 `msg.type === 'PING'`：
    - `PING` 不消耗牌局操作 `wsLimiter` 配额，改走独立的轻量心跳防洪限流（例如每秒最多允许若干次 `PING` 防止恶意刷屏），正常保活一律回 `PONG`；
    - 其余全部业务消息照常受 `wsLimiter` 保护，保持安全边界不降级。

### 2.3 服务端新增单测（`packages/server/src/server.test.ts`）
- 新增独立单测覆盖：
  1. 空闲 `WAITING` 房间超过 `waitingRoomIdleTtlMs` 后被自动解散：房内客户端收到解散通知，`rooms` / `roomCodeToId` / `userToRoom` 全部清空，玩家可立即创建/加入新房；
  2. 当牌局操作 `wsLimiter` 配额打满触发 `RATE_LIMITED` 时，`PING` 心跳仍正常返回 `PONG`，且发送多次正常 `PING` 不会挤占后续业务消息配额。

---

## 三、[P2-Round 4 核心 #2] 3D 场景构图精修

### 3.1 `packages/client/src/three/Lobby3DScene.ts:1422-1425` — 抬升大厅 3D 悬浮字牌净空
- 当前 `this.heroTilesGroup.position.set(0, 1.46, 0.36)` 在 `1440x900` 视口下，三张悬浮和田玉大字牌（`贰 柒 拾`）下缘略贴近龙泉青瓷茶壶嘴与博山熏炉盖。
- 将 `heroTilesGroup.position.y` 温和抬升约 8–10%（如 `1.58` ~ `1.60`，同步微调浮动振幅或聚光呼吸基准如有需要），确保三张玉牌在月洞门前从容舒展、与茶具及香炉保持清晰立体净空，同时不被顶部标题压裁。

### 3.2 `packages/client/src/three/Table3DCanvas.tsx:274-296` — 调整 3D 余牌胶囊位置防贴合自牌河
- 当前 `table-3d-deck-count`（`余 N`）固定在 `left: '50%', top: '56%'`，当本家 3D 牌河累计 2 张以上弃牌时，`余 N` 胶囊容易轻擦本家牌河边缘。
- 将 `table-3d-deck-count` 温和向左上方微调（例如 `left: '42%'` ~ `'44%'`, `top: '52%'` ~ `'53%'`，结合 `1280x720` 与 `1440x900` 实测微调），使其同时远离牌桌中央「正宗湖南字牌」水印与本家 3D 弃牌河，文字清晰易读。

---

## 四、发布同步与冻结后完整 QA 验收（严格按 `AGENTS.md`）

1. **版本同步与 APK 构建（在冻结前完成）**：
   - 将版本统一升至 **`v2.11.38 / Build 58`**：
     - `packages/client/android/app/build.gradle`（`versionName "2.11.38"`, `versionCode 58`）
     - `packages/client/src/services/updater.ts`（fallback `'2.11.38'` / `58`）
   - 运行 `./scripts/build-apk.sh --version 2.11.38 --version-code 58 --notes 'Phase-2 Round 4 服务端加固与 3D 精修' --notes '320px 侧家牌河并排防重叠与更新提醒避让 Dock' --notes '空闲等待房 TTL 清理与心跳限流解耦'`（确保 `releases/latest.json` 写入本轮准确 `releaseNotes`，且 `releases/youxian-penghu.apk` 与 `/var/www/youxian-penghu-apk/youxian-penghu.apk`、`releases/SHA256SUMS.txt` SHA-256 完全一致）。
2. **源码与 APK 全部冻结后，由独立测试代理运行完整 QA**：
   - `npm run typecheck`（exit 0）
   - `npm test`（shared + server + client 全部通过，含本轮新增的 AI/SW/Server TTL & PING 单测）
   - `npm run build`（exit 0）
   - `npm run qa:games`（**单机 900/900 + 四人联机 900/900 + Gold 12/12 + 重连 3/3**，exit 0）
   - **持久化证据**：将 `QA-REPORT.md`、`STARTED_AT_UTC.txt`、`COMPLETED_AT_UTC.txt`、`LATEST_FINAL_FILE.txt`、`summary.json` 以及 `offline/`、`online/`、`gold/`、`reconnect/` 留存于 `qa-baseline-20261220/final-qa/phase2-round4-build58-<UTC>/`（确保 QA 完成时间严格晚于全部源码与 APK 修改时间）。
3. **独立资深 UI 工程师五视口 + 3D 实测**（`1440x900`, `1280x720`, `390x844`, `320x568`, `667x375`）：
   - 核验 0 `pageerror`、0 `console.error`、0 横纵向溢出、0 畸形圆按钮；
   - **必检 `320x568` 左/右家有坎组 + 有牌河状态**：实测水平并排后河牌底部与本家头像 / `东` 角标 0 重叠、清晰留白，且操作态 6 组碰撞均为 0；
   - **必检大厅 `发现新版本` 胶囊**：在 `320x568` 与 `390x844` 均位于底部 Dock 上方（`bottom: 84`），不压 Dock 图标；
   - **必检 3D 场景**：`1440x900` 3D 大厅 `贰 柒 拾` 悬浮牌高于茶壶嘴与熏炉盖；`1280x720` 真 3D 牌桌 `canvas=1` 且 `table-3d-deck-count`（`余 N`）远离中央水印与本家牌河。
4. **收尾提交**：
   - 核对 `git status` 干净，提交并推送至 `origin/main`。
