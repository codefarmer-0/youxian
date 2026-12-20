# 攸县碰胡 Phase-2 Round 3/6 深度精修任务单（2026-12-20）

- **基线提交**：`af03f9f`（Phase-2 Round 2，v2.11.36 / Build 56）
- **目标版本**：`v2.11.37 / Build 57`
- **协作分工**：严格遵守仓库 `AGENTS.md`——主工程师负责修复、构建与集成；指派独立资深 UI 工程师做真机级多视口/交互验证并直接精修；指派独立测试工程师在**源码与 APK 全部冻结之后**执行完整 `npm run typecheck`、`npm test`、`npm run build`、`npm run qa:games`（单机 900 局 + 四人联机 900 局 + 12 场 Gold + 3 项重连），保留逐局证据并把 `summary.json` 与关键日志持久化进 `qa-baseline-20261220/final-qa/` 目录。

---

## 一、[必修 P2-Round 2 遗留] 共享 AI 与听牌评分 3 项精准修复

### 1.1 `packages/shared/src/ai.ts:835-910` — 修复 `unseen === 0` 短路导致双龙防守不可达（P1）
- **根因**：`visibleCodeCounts` 同时统计了己方 `hand`（`:136-138, 226-228`）和对手明面 `PENG`/`CHOU_SAO`（`+3`，`:112-123`）。实战中玩家只有手里捏着第 4 张牌时才能打出该 `code`，此时 `visibleCodeCounts[code] === 4`、`unseen === 0`。当前 `ai.ts:845` 的 `if (unseen === 0) return -55;` 直接返回最安全分 `-55`，完全绕过了 `:896-898` 的 `opp.openDoubleDragonCodes.has(code)` 检查，反而让 HARD AI 优先把第 4 张牌送给对手明跑触发 40× 双龙终局！
- **修复要求**：
  - 在 `computeDiscardDangerScore` 中，**必须先于** `if (unseen === 0) return -55;` 检查对手公开 `PENG`/`CHOU_SAO`（即 `opp.openDoubleDragonCodes.has(code)`）的第 4 张点跑风险：
    - 当 `ctx.config.autoWinSpecialHand && opp.tiPaoCount >= 1` 且 `opp.openDoubleDragonCodes.has(code)` 时，施加极高危险分（例如 `+180` 或直接计入高危累加，**绝不可返回 `-55`**）；
    - 即使 `opp.tiPaoCount === 0`（或未开自动终局），给对手明 `PENG`/`CHOU_SAO` 送第 4 张明跑也绝非 `-55` 绝张安全牌，至少叠加非安全点跑风险（例如 `+28`）；
    - 仅当没有任何对手持有该牌的公开 `PENG`/`CHOU_SAO`（即真正无处可跑/可碰/可胡的死绝张）且 `unseen === 0` 时，才返回 `-55`。
  - **必补真实场景单测**（`packages/shared/src/tests/round2Regression.test.ts` 与 `aiStrength.test.ts`）：构造 seat 0 **手牌中真正持有第 4 张同码牌**（`unseen === 0`）的局面，验证 HARD AI 的危险分显著为正且坚决不打出该送双龙牌！

### 1.2 `packages/shared/src/ai.ts:157-166, 252-261` — 修复脱敏态 `hasHiddenTripletRisk` 一致性缺失（P1）
- **根因**：`sanitizeMeld`（`packages/shared/src/sanitizer.ts:18-27`）会剥离对手暗扫/暗坎的 `tileCode`（变为 `undefined`）。`ai.ts:258` 把 `if ((m.type === 'SAO' || m.type === 'KAN') && m.hidden === true) hasHiddenTripletRisk = true;` 嵌套在了 `if (!isOwner && m.tileCode !== undefined)` 内部，导致权威态 `buildVisibleContextFromGame`（`:163`）生效，但脱敏态 `buildVisibleContextFromSanitized`（`:258`）中 `hasHiddenTripletRisk` 恒为 `false`，破坏权威/脱敏一致性！
- **修复要求**：
  - 在 `buildVisibleContextFromGame`（`:159-165`）与 `buildVisibleContextFromSanitized`（`:254-260`）两处，将 `if (!isOwner && (m.type === 'SAO' || m.type === 'KAN') && m.hidden === true) hasHiddenTripletRisk = true;` 移出 `m.tileCode !== undefined` 分支，使其无论 `tileCode` 是否脱敏都严格一致。
  - **必补脱敏一致性单测**：使用经 `sanitizeGameState` 脱敏后的局面（对手持暗 `SAO` 或暗 `KAN` 且 `tiPaoCount >= 1`），验证 `buildVisibleContextFromSanitized` 与 `buildVisibleContextFromGame` 计算出的 `hasHiddenTripletRisk` 及弃牌危险分完全一致。

### 1.3 `packages/shared/src/tingHelper.ts:210-239` — 修复仅点炮可胡进张误标 `ZI_MO`（P2）
- **根因**：`tingHelper.ts:211-221` 构造 `otherBest` 时传入 `winSource: 'DISCARD', loserSeat: null`，但 `scoring.ts:251` 要求 `winSource === 'DISCARD' && loserSeat !== null && loserSeat !== winnerSeat` 才会标记 `effectiveLoserSeat` / `DIAN_PAO`。因此仅靠他家出牌可胡（`selfCandidates.length === 0`）的听口仍被标成自摸，客户端 `GameTableScreen.tsx:551` 误显示为 `每家X分` 而非 `包付X分`。
- **修复要求**：
  - 为 `otherBest` 传入合法的虚拟对手座次 `loserSeat: ((viewerSeat + 1) % 4) as SeatIndex`；
  - 当 `selfBest` 与 `otherBest` 同时存在时，按总胡分比较（`selfBest.evaluation.perOpponentHuScore * 3` 对比 `otherBest.evaluation.packageHuScore`），**相等时优先取 `selfBest`**，保证双来源听口继续保留自摸 `每家` 语义且 `paoShuang.test.ts` 等既有单测全部绿灯，同时纯点炮听口准确输出 `DIAN_PAO` / `packageHuScore`；
  - **必补单测**：构造「自摸不可胡、仅他家点炮可胡」听牌局面，验证返回的 `TingHint` 的 `huTypes` 含 `DIAN_PAO` 且 `maxPoints` 等于 `packageHuScore`。

---

## 二、[P2-Round 3 核心 #1] Android 原生返回键 / 手势返回桥接 + 音频权限清理

### 2.1 `packages/client/android/app/src/main/java/com/xiangyun/youxianpenghu/MainActivity.java`
1. **原生返回键桥接（`OnBackPressedDispatcher`）**：
   - 使用 `androidx.activity.OnBackPressedCallback` 注册原生返回拦截，通过 `WebView.evaluateJavascript` 调用统一的 JS 返回处理入口（如 `window.__youxianHandleNativeBack?.()` 或触发 `window.dispatchEvent(new CustomEvent('youxian:native-back'))` 并回传消费结果）。
   - 若 JS 已消费该返回事件（关闭弹窗、弹出退出确认、或显示第一次「再按一次返回退出应用」提示），原生层**不退出 Activity**；仅当 JS 明确确认允许退出（如大厅/登录页 2 秒内第二次按返回，或 WebView 未就绪兜底）时，才执行 `finish()` / `moveTaskToBack(true)`。
2. **生命周期权限请求清理（`onDestroy`）**：
   - 覆写 `onDestroy()`：若 `pendingAudioPermissionRequest != null`，调用 `pendingAudioPermissionRequest.deny()`（做防御性 try/catch）并置为 `null`，避免 Activity 销毁时 WebView `PermissionRequest` 泄漏。

### 2.2 `packages/client/src/components/ModalShell.tsx`、`packages/client/src/App.tsx`、`packages/client/src/components/GameTableScreen.tsx`
- 在 `ModalShell.tsx` 导出干净的栈顶关闭助手（如 `closeTopModal(): boolean`，尊重 `hideClose` 与顶层 `modalStack` 顺序，避免重复关闭或破坏焦点恢复）。
- 统一监听 `window` 上的 `'youxian:native-back'` 自定义事件（同时暴露 `window.__youxianHandleNativeBack` 供原生 `evaluateJavascript` 同步获取 `boolean` 消费状态，返回值 `'consumed'` / `'exit'` 清晰无歧义），按严格优先级处理：
  1. **顶层浮层 / 弹窗优先关闭**（单次返回只关最顶层 1 个）：
     - 打开的 `ModalShell` 弹窗（`Settings` / `Shop` / `Rules` / `ScoringQuick` / `Profile` / `Update` / `Leaderboard` / `Relief` / `SignIn` / `Teahouse` / `CreateRoom` / `JoinRoom` / `OfflineSetup` / `ReplayViewerModal` / `OnlineRequired` / 存退确认等，注意 `hideClose` 不可关闭的阻塞弹窗不误关）；
     - 牌桌内非 `ModalShell` 浮层：`FirstPlayGuide`、`showChiPicker`、`recordView`（牌局情报/牌河/过张）、`showCurrentTingPopover`、`showChat`、`showMoreMenu`、`showScoreLedger`、`propPopoverSeat`、`leavePrompt`、`matchingState` 匹配取消。
  2. **牌桌中（`GameTableScreen` 处于主视图且无顶层浮层）**：
     - 调用安全退出流程 `requestExit(false)`（触发退出/存退/解散确认，绝不直接杀掉 App）。
  3. **大厅 / 登录页（无任何弹窗打开）**：
     - 首次按返回：展示国风非阻塞提示条 **`再按一次返回退出应用`**，样式固定于底部 Dock 上方安全区（如 `bottom: 84px`，`pointer-events: none`，`role="status"` + `aria-live="polite"`），在 `320x568` 和 `390x844` 上绝不遮挡大厅底部 Dock 图标，持续约 2 秒；
     - 2 秒内第二次按返回：允许原生退出（返回 `'exit'`，浏览器端仅收起提示不报错）。
- **可测试性**：保留 `window.dispatchEvent(new CustomEvent('youxian:native-back'))` 作为确定性测试入口，并补充客户端单测 + Playwright 实测验证「返回关闭顶层弹窗 -> 再按返回弹出大厅双按退出提示且不压 Dock」。

---

## 三、[P2-Round 3 核心 #2] PWA Service Worker `/index.html` 网络优先 + 非阻塞更新提醒

### 3.1 `packages/client/public/sw.js`
- 当前 `:56-62` 对 `paths.has(path)` 全部采用 cache-first（`serveAsset`），导致 Web 端上线新版本后玩家容易卡在旧版缓存的 `/index.html`！
- **修复要求**：
  - 对导航请求（`request.mode === 'navigate'`）及 `/index.html`（含 `/`）改为 **Network-First with Cache Fallback**：
    - 优先 `fetch(request, { cache: 'no-cache' })`；收到正常 200 HTML 响应时异步刷新 `cacheName` 中的 `/index.html` 并直接返回最新网络响应；
    - 仅当离线或网络失败时回退到缓存中的 `/index.html`；
  - 对带内容哈希的静态资源（`/assets/*`、音频、图片）保留现有 `serveAsset` 缓存优先与 `Range` 206 支持；
  - 保留 `SKIP_WAITING` 消息处理与旧缓存清理逻辑。

### 3.2 `packages/client/src/main.tsx` 与 `packages/client/src/App.tsx`
- 在 `main.tsx` 中注册 Service Worker 后监听：
  - 已有 `registration.waiting`；
  - `registration.addEventListener('updatefound', ...)` -> `installing.state === 'installed' && navigator.serviceWorker.controller`；
  - 派发统一事件（如 `'youxian:sw-update-available'`，携带 trigger 回调调用 `waiting.postMessage({ type: 'SKIP_WAITING' })`），并在 `navigator.serviceWorker` 触发 `controllerchange` 后防重入执行一次 `window.location.reload()`。
- 在 `App.tsx` 中消费该事件，呈现精致、可关闭的国风鎏金更新胶囊：**`发现新版本 · [立即刷新] [稍后]`**：
  - **绝不打断对局**：当处于牌桌打牌中（`phase === 'playing'`）时延迟展示，待回到登录页、大厅、等待房或局间结算时再温和浮现；
  - 点「立即刷新」发送 `SKIP_WAITING` 触发热更新重载；点「稍后」本次会话收起；
  - 仅在非原生 Capacitor Web 环境启用，且不影响桌面/手机窄屏布局（无横向溢出、不压底部 Dock）。
  - 补充客户端单测验证 `sw` 更新事件在打牌态延后、回大厅后显示及点击交互。

---

## 四、[P2-Round 3 顺手视觉精修] `320x568` 窄竖屏侧家牌河防贴边

- **背景**：P2-Round 2 独立 UI 审计（`320x568_02_action.png`）发现，超窄竖屏 `320x568` 下当左家（`leftSeat`）同时拥有 3 张 `吃` 坎组 + 竖排 `variant="river"` 牌河时，`打`/`摸` 来源角标会轻微擦近本家左上角 `东` 徽章。
- **修复要求**（`packages/client/src/components/GameTableScreen.tsx:4630-4665, 4940-4975` 与必要时 `theme.css`）：
  - 在超窄短竖屏（如 `vp.isPortrait && (vp.width <= 340 || vp.height <= 600)`）下，优化左/右家 `MeldCluster` 与 `DiscardStrip` 排布（例如采用 `compactSide` / 靠内侧并排或适度收紧竖屏侧家河牌垂直高度与间距），确保左右家同时有吃/碰坎组与弃牌河时，其底部边界与本家 `东` 徽章保持清晰呼吸间距（零重叠、零擦边）。

---

## 五、发布同步与冻结后完整 QA 验收（严格按 `AGENTS.md`）

1. **版本同步与 APK 构建（在冻结前完成）**：
   - 将版本统一升至 **`v2.11.37 / Build 57`**：
     - `packages/client/android/app/build.gradle`（`versionName "2.11.37"`, `versionCode 57`）
     - `packages/client/src/services/updater.ts`（fallback `'2.11.37'` / `57`）
   - 运行 `./scripts/build-apk.sh --version 2.11.37 --version-code 57`（同时验证 `MainActivity.java` Gradle 编译 0 错误、签名 APK 生成、同步到 `releases/` 与 `/var/www/youxian-penghu-apk/`，且两处 SHA-256 与 `releases/SHA256SUMS.txt`、`releases/latest.json`、`releases/index.html` 完全一致）。
2. **源码与构建产物冻结后，由独立测试代理运行完整 QA**：
   - `npm run typecheck`（exit 0）
   - `npm test`（shared + server + client 全部通过，含本轮新增的所有 AI/ting/native-back/SW 单测）
   - `npm run build`（exit 0）
   - `npm run qa:games`（**单机 900/900 + 四人联机 900/900 + Gold 12/12 + 重连 3/3**，exit 0）
   - **证据持久化**：将本次 QA 的 `QA-REPORT.md`、`STARTED_AT_UTC.txt`、`COMPLETED_AT_UTC.txt`、`LATEST_FINAL_FILE.txt` 及 `qa:games` 生成的 `summary.json` 复制保存到 `qa-baseline-20261220/final-qa/phase2-round3-build57-<UTC>/`（确保存档时间戳严格晚于全部源码和 APK 修改时间）。
3. **独立资深 UI 工程师五视口 + 3D 实测**（`1440x900`, `1280x720`, `390x844`, `320x568`, `667x375`）：
   - 核验 0 `pageerror`、0 `console.error`、0 横纵向溢出、0 畸形圆按钮；
   - 实测 `'youxian:native-back'`：打开弹窗时按一次关闭弹窗、大厅无弹窗时按一次弹出「再按一次返回退出应用」且在 `320x568` / `390x844` 上完全不遮挡底部 Dock；
   - 实测 `'youxian:sw-update-available'`（或等效测试钩子）：大厅出现国风更新胶囊且无溢出，对局 `playing` 态不打断；
   - 实测 `320x568` 真实操作态 6 组碰撞均为 0，且左/右家同时有坎组+牌河时不擦碰本家 `东` 徽章；
   - 实测 `1280x720` 真 3D 牌桌 `canvas=1`、无溢出与报错。
4. **收尾提交**：
   - 核对 `git status` 干净（仅纳入本轮源码、任务单与发布元数据，遵循 `.gitignore`），提交并推送至 `origin/main`。
