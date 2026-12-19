# 湘韵·攸县碰胡 — Round 5 深度精修任务单（R4 结算/回放闭环 + 语音音频加固、断线重连与托管接管、无障碍键盘与极限牌局状态打磨）

日期：2026-12-19  
基线版本：v2.11.31 / Build 51（commit `b291dab`）  
稽核依据：Round 4 独立资深 UI 工程师五视口（含完整实打单局结算/回放与真实 `320×568` 零碰撞实测）Playwright 目视与 DOM 几何稽核 + 独立测试与源码审查

---

## 一、本轮目标

Round 4 已实现里程碑式突破：`320×568` 含默认竖屏提示条的**真实触发操作态**达成 100% 零碰撞（`vsSelf/vsLeft/vsRight/hintVsLeft/hintVsRight` 全为 `0`），`390×844` 商城精选横卡角标重叠与 `金/币` 断字彻底解决，桌面端绿绒内圈留白到位，`ModalShell` 单次 `Escape` 实测仅关一层，一键 `本局回放`、章节跳转、4 档倍速与后置冻结 900+900 QA 全部通过。

但独立实打复盘与代码审查捕获到几项 Round 4 结算/回放细节缺陷，同时我们进入 Round 5 的核心主题——**音频与语音链路防泄漏/防卡死、弱网断线重连与托管接管体验、无障碍与键盘可玩性、以及极限牌局状态验证**。

本轮（Round 5）分为两大板块：
1. **板块 1：Round 4 结算、回放与视觉细节缺陷彻底闭环（Mandatory Gate）**
2. **板块 2：Round 5 核心主题 — 语音/音频可靠性加固、弱网重连与托管一键接管、无障碍/桌面键盘操控、以及极限牌局状态零溢出防线**

---

## 二、板块 1：Round 4 结算、回放与视觉细节缺陷闭环（Mandatory Gate）

### R5-FIX-1：单局结算中文番型标签 & `FinalResultModal` 去重与可滚动逐局战况表
- **定位**：`packages/client/src/components/SettlementModals.tsx:76, 1294-1318`
- **现状缺陷**：
  1. `SettlementModals.tsx:76` 将 `huLabels` 设为 `result.huTypes?.length ? result.huTypes : [result.winType]`，把内部英文枚举（如 `PING_HU`、`ZI_MO`、`PENG_SAN_DA_HU`）直接透传给 `ReplayViewerModal`，导致回放中显示 `胡牌番型 · PING_HU · ZI_MO`！
  2. `FinalResultModal`（`:1294` 与 `:1316`）同时渲染了两个 `本局回放` 按钮，在 `320×568` 底栏挤出 4 颗拥挤按钮。
  3. `showRoundTable`（`:1298-1307`）没有独立的 `maxHeight` 与 `overflowY: 'auto'`，8 局/16 局场次会撑爆布局；且每行仅展示 `我方 ±N`，缺少主胡牌型与四家当局限分盈亏。
- **修复要求**：
  1. `settlementReplayRecord` 中的 `huLabels` 严格使用中文名称（优先 `result.fanBreakdown.map(f => f.name)`，去重回退至 `[result.winType]`），绝不泄露英文枚举名。
  2. 移除 `FinalResultModal` 中重复的 `本局回放` 按钮，保留单一清晰入口。
  3. 为 `showRoundTable` 增加受控滚动容器（`maxHeight` + `overflowY: 'auto'`），每行展示 `第 N 局`、赢家/黄庄、主胡牌型标签、四家当局限分变动及快捷回放入口。

### R5-FIX-2：`ReplayViewerModal` 筛选逻辑、空筛态、高频统计与 `全亮复盘` 真亮牌修复
- **定位**：`packages/client/src/components/ReplayViewerModal.tsx:51, 68-80, 235, 254, 384-386`、`packages/client/src/services/offlinePractice.ts`
- **现状缺陷**：
  1. `ReplayViewerModal.tsx:70` 中 `filter === 'online'` 使用 `/联机|在线|茶楼|金币/`，把单机金币房（`offlinePractice.ts:474` `modeLabel = '单机金币·初级场'`）误归为 `联机`！
  2. `ReplayViewerModal.tsx:254` 空态仅判断 `!records.length` 而非 `!filteredRecords.length`，当筛选命中 0 条时呈现一片空白。
  3. `ReplayViewerModal.tsx:78` 的 `career.fan` 使用 `.find(...)` 返回首条而非最高频番型，且 `career.wins` 与 `filter === 'wins'` 口径不一致。
  4. `全亮复盘 / 我方视角` 按钮错塞在 `东座·我` 玩家卡片内手牌下方（`:386`）；且默认 `viewMode` 为 `'self'`（终局复盘却把三家盖着），同时 `:384` 使用 `viewMode === 'self' && seat !== mySeat ? true : t.faceDown`——若回放帧中对手手牌带有 `t.faceDown = true`，切到 `'all'` 时对手牌依然盖着！
  5. 通过结算弹窗 `本局回放` 直接打开单局回放时，左上角仍显示容易误导的 `← 战绩`。
- **修复要求**：
  1. `online` 筛选改为 `!/单机/.test(record.modeLabel)`（或显式字段区分单机/联机），彻底排除 `单机金币`。
  2. 当 `records.length > 0 && filteredRecords.length === 0` 时展示友好的筛选空状态卡片 + 一键 **`重置筛选`** 按钮。
  3. `career.fan` 统计真实出现频次最高的番型，并统一 `career.wins` 与 `filter === 'wins'` 的胜局判定函数。
  4. 将 `全亮复盘 / 我方视角` 切换胶囊移至**回放器顶部控制栏**，默认开启 `'all'`（全亮复盘），并修正 `:384`（`viewMode === 'all' ? false : (seat !== mySeat ? true : Boolean(t.faceDown))`）以及核对单机回放帧数据（仅在局末归档的回放中保留四家真实牌面，**严格零局中泄密**），**通过实机截图确认 `全亮复盘` 下四家手牌均正面亮出、切回 `我方视角` 后三家翻暗**。
  5. 直接从结算弹窗打开单局回放时，返回按钮显示 `← 返回结算`（点击直接回到结算弹窗）。

### R5-FIX-3：两项 Round 4 细微视觉收口
- **实施要求**：
  1. `packages/client/src/components/CommercialModals.tsx`：为精选横卡的标题+`组合礼包`徽标外层容器添加 `flexWrap: 'wrap'`，彻底消除 `320×568` 下 `单机组合礼盒` 竖拆为单字一列（`单/机/组/合/礼/盒`）的问题。
  2. `packages/client/src/components/LobbyScreen.tsx:720-726`：将柔和的水平边缘渐隐 `maskImage` / `-webkit-mask-image` 重新施加在**内层 `.marquee-track` 滚动包裹容器**上（绝不套在外层整条栏），既恢复跑马灯柔和渐隐又保持左侧喇叭图标 100% 不透明。

---

## 三、板块 2：Round 5 核心主题 — 语音/音频加固、断线重连与托管接管、无障碍与极限状态

### R5-VOICE-1：按住说话录音器防麦克风泄漏 & 语音播放队列防永久静音/鸭化卡死
- **定位**：`packages/client/src/utils/voiceRecorder.ts:52-239`、`packages/client/src/components/GameTableScreen.tsx`
- **现状隐患**：
  1. `HoldToTalkRecorder.start()`（`voiceRecorder.ts:68`）在 `await navigator.mediaDevices.getUserMedia({ audio: true })` 返回后未再次检查 `if (this.cancelled)`：如果玩家在授权弹窗/异步启动完成前已松手，麦克风采集流会持续开启直到最大时长，造成隐私与电量泄漏。
  2. 页面切后台（`visibilitychange` / `pagehide`）或离开牌桌组件卸载时，未自动中止录音并立即释放 `MediaStream` 音轨。
  3. `VoicePlaybackQueue`（`voiceRecorder.ts:166-239`）缺少 `stopAll()`，离开房间或用户在设置中静音/关闭语音时，正在播放的远端语音不会被中止；`replayNow()` 打断当前 `<audio>` 前未先清理旧 `onended`/`onerror` 回调；且缺少播放看门狗定时器——若移动端 WebView `<audio>` 卡死未触发 `ended`/`error`，`this.playing` 会永远卡在 `true` 且 BGM 永远被压低（`bgmDucked = true`）！
- **修复要求**：
  1. `HoldToTalkRecorder.start()` 在 `await getUserMedia()` 返回后立即检查 `if (this.cancelled)`，若是则立刻停止全部 `stream.getTracks()` 并退出；新增 `forceCancel()`，在牌桌卸载及 `visibilitychange`（`document.hidden`）/ `pagehide` 时自动取消录音并释放麦克风。
  2. `VoicePlaybackQueue` 新增 `stopAll()`，在退出房间、静音或关闭语音开关时清空队列、停止当前 `<audio>` 并恢复 BGM 音量；在 `replayNow()` 中先解除旧 `onended`/`onerror` 再停播；增加播放看门狗定时器（`CHAT_VOICE_MAX_DURATION_MS + 3000` ms，正常结束/报错时立即 `clearTimeout`），彻底杜绝永久卡死与 BGM 永久鸭化。
  3. 核查移动端/短横屏下按住说话录音浮层（波形动画 + 时长计时 + `松开发送 · 上滑取消` 提示）的清晰度与零溢出。

### R5-NET-1：弱网断线秒级感知、主动“立即重连”与全视口托管接管体验
- **定位**：`packages/client/src/services/wsClient.ts:45-225`、`packages/client/src/components/GameTableScreen.tsx:1673-1695, 2270-2445, 3135-3165`、`packages/client/src/App.tsx`
- **实施要求**：
  1. **断网秒级感知与主动重连**：`GameWsClient` 订阅 `window` 的 `'offline'` 事件（并在 `disconnect()` 中正确 `removeEventListener` 防止泄漏），一旦设备断网立即进入重连感知状态（不再白等最多 9 秒心跳超时）；暴露手动重连触发方法（如 `reconnectNow()`）。
  2. **断线重连浮层升级**：在 `GameTableScreen` 断线遮罩中展示清晰的重连状态与显眼的 **`立即重连`** 按钮（保留 10 秒后的 `刷新页面` 兜底按钮），玩家切 Wi-Fi/出电梯可一键立刻恢复。
  3. **全视口托管（`托管中`）接管体验核验**：检查 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375` 五视口下进入 `hosted` 状态时的托管提示与 **`一键接管`** 按钮——必须醒目可点、与手牌区/顶栏/操作栏 **0px 碰撞**，且在取消托管（接管）后平滑恢复正常提示。

### R5-A11Y-1：无障碍状态播报、高对比焦点环与桌面键盘打牌支持
- **定位**：`packages/client/src/components/GameTableScreen.tsx`、`packages/client/src/styles/theme.css`
- **实施要求**：
  1. **屏幕阅读器实时播报区**：在牌桌内新增视觉隐藏的 `<div className="sr-only" role="status" aria-live="polite">` 播报节点，在轮到自己出牌、出现吃/碰/胡操作提示、进入/退出托管、断线/恢复重连时更新简洁中文状态文本。
  2. **高对比 `:focus-visible` 金色焦点环**：在 `theme.css` 中为顶部 HUD 按钮、手牌槽、吃/碰/胡操作印章、大厅入口卡及弹窗按钮统一补齐清晰高对比 `:focus-visible` 金边外轮廓（仅键盘聚焦显示，不影响鼠标/触控点击观感）。
  3. **桌面安全键盘打牌**（2D 牌桌）：当无任何弹窗/引导/聊天输入框/情报抽屉打开且焦点不在输入控件内时，支持：
     - `ArrowLeft` / `ArrowRight`：在己方手牌间移动选中牌；
     - `Enter` / `Space`：在 `isMyTurnDiscard` 且已选中可出牌时执行出牌；
     - `Escape`：依次安全关闭选吃面板 / 情报抽屉 / 离开确认（不与 `ModalShell` 的 `modalStack` 冲突）。

### R5-EDGE-1：极限牌局状态零溢出防线
- **实施要求**：
  - 逐一检查并加固以下极限场景在五视口（尤其 `320×568`、`390×844`、`667×375`）下的布局稳定性：
    1. 满手 `15` 张牌 + `10` 列手牌叠放；
    2. 玩家落桌 `4` 组门子（含 4 张竖叠 `提`/`跑`）；
    3. `五福报警` 激活态（红金角标 + 桌面边缘警示光效，遵循 `reducedMotion`）；
    4. 牌墩 `低牌警示`（`<= 5` 张余牌）；
    5. `解散房间投票` 弹窗（`ChatAndVoteOverlays.tsx`）与 12 字符超长中文昵称（优雅截断不撑爆卡片）；
    6. 全局 `reducedMotion="true"` 模式零闪烁、静态可读。

---

## 四、严格验收标准与 `AGENTS.md` 执行纪律

1. **单元测试补充**：
   - 为可脱离浏览器测试的核心纯逻辑补充单元测试（如 `ReplayViewerModal` 筛选/高频番型/胜率统计纯函数、或 `voiceRecorder` 取消/看门狗状态机，保持现有 `shared` 56 + `server` 23 全绿）。
2. **独立资深 UI 工程师五视口实机目视 + DOM 几何审查**：
   - 覆盖 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375`；
   - **必检 Round 4 闭环截图**：
     - 完整打完一局（或至少一局结算）后点击 `本局回放`：确认中文 `huLabels`（无 `PING_HU`/`ZI_MO`）、返回按钮为 `← 返回结算`、顶部栏出现 `全亮复盘 / 我方视角` 开关、默认 `全亮复盘` 下**四家手牌正面全部可见**且切换 `我方视角` 后三家翻暗；
     - 战绩筛选：`单机金币` 不出现在 `联机` 下，空筛选态展示友好提示+`重置筛选`；
     - `320×568` 商城精选横卡 `单机组合礼盒` 不再单字竖折；大厅跑马灯内层柔和渐隐且左侧喇叭 100% 不透明；
   - **必检 Round 5 核心截图与断言**：
     - `托管中` 状态与 `一键接管` 按钮在五视口（含 `320×568`、`667×375`）零碰撞；
     - 桌面键盘 `ArrowRight` 选牌 + `Enter` 出牌实测有效且不与弹窗冲突；
     - `reducedMotion="true"` 与极限状态（低牌/多门子/长昵称）零溢出；
     - 真实 `320×568` 含默认提示条操作态六项碰撞继续保持全部为 `0`；
     - 全局 0 `pageerror`、0 `console.error`、0 React warning、0 failed request、0 视口 X/Y 溢出。
3. **独立测试工程师后置冻结全量回归**：
   - 在**所有源码、CSS、单测及 APK 版本号/元数据全部同步冻结后**，执行：
     - `npm run typecheck`
     - `npm test`
     - `npm run build`
     - `npm run qa:games`（单机 900 局 + 四人联机 900 局 + Gold 12/12 + 重连 3/3，失败局号为空）
   - 确认 QA `summary.json` 时间戳严格晚于最后一个修改的源码/发布文件。
4. **版本与交付核对**：
   - 核对 `git status` 干净、提交推送至 `origin/main`，同步的 APK 版本号、`updater.ts` 默认兜底版本、SHA-256 及 `/var/www/youxian-penghu-apk/youxian-penghu.apk` 完全一致。
