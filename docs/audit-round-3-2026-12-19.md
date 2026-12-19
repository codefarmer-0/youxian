# 湘韵·攸县碰胡 — Round 3 深度精修任务单（3D 关键回归闭环 + 登录/大厅/商城/茶楼/社交/弹窗全栈打磨）

日期：2026-12-19  
基线版本：v2.11.29 / Build 49（commit `616b19f`）  
稽核依据：Round 2 独立资深 UI 工程师五视口（含 3D 牌桌与 Round 3 预勘）Playwright 目视与 DOM 几何稽核 + 独立测试与源码审查

---

## 一、本轮目标

Round 2 已彻底达成 `667×375` 零碰撞、`320×568` 大厅零遮挡+渐隐、顶栏按钮高度 `34px/32px` 严格统一、1:1 正圆图标、结算四家摊牌含桌面门子、10 列大小写已见牌统计（含明摸/打出当前牌）、首次引导暂停与 Esc 关闭，以及严格后置冻结的 900+900 QA 闭环。

但独立视觉与代码审查同时捕获到 **1 项高危 3D 视觉回归**（3D 中央当前牌 `SPOTLIGHT_TILT_X = -1.02` 朝相机反方向仰倒，玩家看到的是暗红色牌背边缘而非正向牌面）、**1 处 320×568 竖屏提示条存在时的 4px 残余轻擦**，以及若干 Round 2 代码细节。

本轮（Round 3）分为两大板块：
1. **板块 1：Round 2 必改回归与代码细节闭环**（3D Spotlight 正向立姿、3D 关联手牌金玉光晕、3D 余牌铭牌定位与阶段门控、`React.memo` 修复、320px 含横幅态零轻擦、3 处代码细节）
2. **板块 2：Round 3 核心主题 — 登录、大厅、商城、签到/救济/排行/亲友圈茶楼、候局室、聊天表情与弹窗体系的顶级视觉与工程精修**

---

## 二、板块 1：Round 2 必改回归与代码细节闭环（Mandatory Gate）

### R3-FIX-1：【高危回归】3D 中央当前牌（Spotlight）反倾修复、牌墩 `余 N` 铭牌避让水印与 3D 关联手牌高辨识金光
- **现状缺陷**：
  1. `packages/client/src/three/Table3DEngine.ts:55` 将 `SPOTLIGHT_TILT_X` 改为 `-1.02`，导致 3D Spotlight 牌张**背向南侧玩家相机仰倒**，实机截图（`1280×720` 3D 模式）中玩家只能看到暗红牌边/背面而非牌面汉字！
  2. `packages/client/src/three/Table3DCanvas.tsx:273-295` 的 `table-3d-deck-count` 位于 `left: 50%; top: 47%`，直接盖在绿绒桌面的 `正宗湖南字牌` 的 `正` 字上；且未按 `state.phase === 'playing'` 门控，候局室（`waiting`）也会错误显示余牌铭牌。
  3. `packages/client/src/three/Hand3DController.ts` 中 `actionLinkedTileIds` 仅产生 `0.09` 的微弱抬升，缺少醒目的暖金发光/边缘高亮，与 2D 牌桌鲜明的吃碰胡高亮存在明显体验落差。
  4. `packages/client/src/components/GameTableScreen.tsx:3448` 每次渲染都执行 `actionLinkedTileIds={Array.from(actionLinkedTileIds)}` 产生新数组引用，导致 `<Table3DCanvas>` 的 `React.memo` 在每秒倒计时跳动时持续失效，反复触发 `engine.syncHand3D(...)`（`Table3DCanvas.tsx:210-228`）。
- **修复要求**：
  1. 反转/校准 `SPOTLIGHT_TILT_X`（及起止/落位动画旋转角 `Table3DEngine.ts:55, 2446, 2491, 2592, 2644, 2962, 2973`），使 3D 中央当前牌**牌面正向朝向南侧玩家相机**（建议约 `50°–60°` 立体立姿，字面与红黑墨色一眼清晰，**必须通过 3D 实机截图肉眼确认牌面正向可见**）。
  2. 将 `table-3d-deck-count` 锚定到 3D 牌墩下方/旁侧清晰空位（例如避开桌心 `攸县碰胡 / 正宗湖南字牌` 水印区域），并严格门控为仅在 `state.phase === 'playing'`（且牌墩存在）时渲染。
  3. 在 `Hand3DController.ts` 中为 `isLinked` 关联手牌增加清晰可辨的暖金/翠玉自发光或高光边框反馈 + 舒适上浮高度（与选中态层次清晰区分），确保 3D 操作态截图一眼能看出哪些手牌参与吃/碰/胡或选吃下比。
  4. 在 `GameTableScreen.tsx` 使用 `useMemo` 稳定化传给 `<Table3DCanvas>` 的 `actionLinkedTileIds` 数组，保住 `React.memo` 零无效重绘。

### R3-FIX-2：`320×568` 竖屏含默认“建议横屏”提示横幅时的操作栏/气泡最后 4px 零轻擦
- **现状缺陷**：
  - 在 `320×568` 且未手动关闭默认顶部竖屏提示条时，由于 `.game-action-dock` 左偏、提示气泡右移，`下家出牌` 区域与左家手牌数 `14` 轻擦约 `3.7px`，提示气泡右端与右家分数轻擦约 `4px`。
- **修复要求**：
  - 将超窄竖屏（`<= 340px`）的 `.game-action-dock` 向下微调约 `12–14px` 落入己方座位上方的充裕留白带，并将紧凑提示气泡居中（控制单行限宽），确保**无论顶部竖屏提示横幅是否展开**，`actionVsLeftSeat`、`actionVsRightSeat`、`actionVsSelfSeat`、`actionVsHandTiles`、`hintVsSeats` 全部严格为 `0`。

### R3-FIX-3：Round 2 遗留 3 处代码细节修复
- **定位与要求**：
  1. `packages/client/src/components/GameTableScreen.tsx:6835`：单机不限时（`state.mode === 'offline'` 或 `state.turnCountdownSec <= 0`）时，情报抽屉顶部状态文案颜色改为温润暖金 `#fde68a`，仅在真实联机倒计时 `state.mode !== 'offline' && state.turnCountdownSec > 0 && state.turnCountdownSec <= 5` 时显示警示珊瑚红 `#fca5a5`。
  2. `packages/client/src/components/GameTableScreen.tsx:3056`：将 `soundEngine.playTurnNotice()` 与视觉动效偏好 `themePrefs.reducedMotion` 解耦——开启“减少动画”仅跳过 `tryLightHaptic`，不得静默关闭轮转提示音。
  3. `packages/client/src/components/GameTableScreen.tsx:1699-1709`：将 `finishFirstPlayGuide` 补入 `Escape` 键盘监听 `useEffect` 依赖数组，避免闭包陈旧。

---

## 三、板块 2：Round 3 核心主题 — 登录、大厅、商城、茶楼、候局室、社交与弹窗体系全栈精修

### R3-LOBBY-1：大厅顶栏去重、跑马灯边缘渐隐与移动端触控舒适度升级
- **定位**：`packages/client/src/components/LobbyScreen.tsx:635-765, 1150-1165`、`packages/client/src/styles/theme.css`
- **实施要求**：
  1. 桌面端去除右上角与底部 Dock 重复的 `设置` 圆形入口（`LobbyScreen.tsx:693`），保留底部 Dock 上带更新红点提示的 `设置` 入口，释放顶栏呼吸感。
  2. 为大厅顶部公告跑马灯容器（`LobbyScreen.tsx:752` `.marquee-track` 外层）增加柔和的左右 `mask-image` / `-webkit-mask-image` 渐隐边缘，彻底消除文字在左右边界被生硬一刀裁切的问题。
  3. 提升大厅顶部 `音效` / `音乐` / `全屏` 圆形图标按钮在移动端与桌面端的触控尺寸（由当前 `29×29px` 提升至 `>= 34×34px` 且严格 1:1 正圆），同步优化 `⇄ 切联机` 与货币 `+` 按钮的触控舒适度，确保 `320×568` 零挤压、零重叠。

### R3-SHOP-1：商城、签到、救济金、排行榜与亲友圈茶楼弹窗精修及异步安全加固
- **定位**：`packages/client/src/components/CommercialModals.tsx`
- **实施要求**：
  1. **消除商城 5 格双列末项孤儿留白**（`390×844` 实测缺陷）：当双列网格出现奇数个商品/礼盒（如第 5 项 `单机组合礼盒`）时，将该特惠礼盒设为跨整行横向精选卡（`gridColumn: '1 / -1'`），赋予清晰的主推视觉层次，彻底消灭右下角大块空洞。
  2. **修复金额断字**：为所有货币金额与单位（如 `12,000 金币`、`600 元宝`）添加 `whiteSpace: 'nowrap'`（或紧凑 `tabular-nums`），彻底杜绝 `12,000 金 / 币` 这种词中断行。
  3. **异步卸载安全与状态清理**：在 `CommercialModals.tsx` 中为商城购买（`handleBuy` / `handleMaxAssets`）及亲友圈茶楼（创建/加入/审批/成员管理）等异步操作增加 `mountedRef` 卸载保护，并在切换 Tab 时干净重置瞬态错误/加载提示，避免卸载后 `setState` 或跨 Tab 串错提示。
  4. **五视口全弹窗核验**：目视检查商城、每日签到、救济金、排行榜、亲友圈茶楼弹窗在 `1440×900`、`390×844`、`320×568`、`667×375` 下的排版紧凑度、按钮零断行、无横向溢出与滚动体验。

### R3-MODAL-1：单机设置弹窗、个人档案弹窗、登录页与通用弹窗壳（ModalShell / Chat）工程与视觉升级
- **定位**：`Modals.tsx`、`ProfileModal.tsx`、`LoginScreen.tsx`、`ChatAndVoteOverlays.tsx`、`ModalShell.tsx`
- **实施要求**：
  1. **`OfflineSetupModal`（`Modals.tsx:1941-1953`）真正拆行**：将当前仍挤在同一行导致 `跟醒` 孤字折行的布局，彻底拆分为独立的两行网格：`对局局数`（`4局` / `8局` / `16局`）与 `醒牌玩法`（`无醒` / `翻醒` / `跟醒`），所有选项单行齐整、零孤字折行。
  2. **`ProfileModal`（`ProfileModal.tsx:52, 178-295`）**：
     - 移动端将 `保存资料` 按钮与昵称输入/操作区规整排布，消除第二行右侧大片空白；
     - 在 `useEffect` 清理函数中清除 `savedNotice` 的 `setTimeout`，避免弹窗快速关闭后的悬空定时器。
  3. **`LoginScreen`（`LoginScreen.tsx:889-985`）**：
     - 为单机昵称弹窗（`offlineNick`）补齐 `Enter` 键直接提交；
     - 在 `login` / `register` / `server` / `offlineNick` 弹窗切换或关闭时自动清空 `localError`；
     - 为账号、密码、昵称输入框补充语义化 `aria-label`，并检查 `320×568` / `667×375` 登录页留白与卡片呼吸感。
  4. **`ChatAndVoteOverlays`（`ChatAndVoteOverlays.tsx:374, 425`）与 `ModalShell`（`ModalShell.tsx:40-55`）**：
     - 用 ref 托管快捷表情/短语发送后的 `setTimeout(onClose, 100)` 并在卸载时清理；
     - `ModalShell` 在 `Escape` 处理中调用 `e.stopPropagation()` 防止嵌套弹窗被一并穿透关闭，并在打开时记录 `document.activeElement`、关闭时安全恢复焦点。
     - 核查候局室（`WaitingRoomScreen`）与聊天/表情/互动道具抽屉在竖屏和短横屏（`667×375`）下的布局整洁度与触控热区。

### R3-TABLE-1：收口 Round 1/2 遗留的两项牌桌 P2 质感升级
- **定位**：`packages/client/src/components/GameTableScreen.tsx:710-1532`、`packages/client/src/styles/theme.css`
- **实施要求**：
  1. **SeatPlate 分数层级升级**（`GameTableScreen.tsx:1286-1291`）：将容易引起歧义的原始 `0 (-40)` / `0 (+40)` 升级为清晰分色的 `总 0` + `喜-40`（或 `喜+40`，零喜分时可简洁展示 `总 0`），保证 `320×568` 单行不溢出且一眼区分总积分与实时喜分。
  2. **桌面端绿绒内圈呼吸感**：在 `1280×720` / `1440×900` 牌桌为四家座位与落桌门子/弃牌河增加温和内圈边距（稳落绿绒桌面内，不再紧压红木雕花外框），并确保己方 4 张竖叠 `提` 与左下角 `东` 方位徽标留有清晰间隔。

---

## 四、严格验收标准与 `AGENTS.md` 执行纪律

1. **独立资深 UI 工程师五视口实机目视 + 强制 DOM 碰撞断言**：
   - 覆盖 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375`；
   - **必检 3D 实机截图**：必须亲眼目视检查 3D 牌桌操作态截图，确认：① 中央 Spotlight 牌面正向面向玩家且汉字/红黑墨清晰可读；② `余 N` 牌墩铭牌不遮挡桌心水印且仅在 `playing` 阶段显示；③ 3D 手牌关联牌具有醒目暖金/翠玉高光；
   - **必检 `320×568` 含默认竖屏提示条态**：六项碰撞断言（`actionVsSelfSeat`、`actionVsLeftRightSeats`、`actionVsHandTiles`、`actionVsRightControls`、`hintVsSeats`、`lobbyCardVsDock`）全部严格为 `0`；
   - **必检 Round 3 核心页面截图**：Login、Lobby（无重复设置键 + 跑马灯柔和渐隐 + 顶栏圆钮 `>=34px` 1:1）、Shop（5 项精选横卡无孤儿留白 + 金额零断字）、SignIn/Relief/Leaderboard/Teahouse、OfflineSetup（两行独立不折行）、Profile（无空白行）、Chat/Emoji 抽屉、牌桌 SeatPlate `总/喜` 与桌面内圈边距；
   - 全局 0 `pageerror`、0 `console.error`、0 failed request、0 视口 X/Y 溢出。
2. **独立测试工程师后置冻结全量回归**：
   - 在**所有源码、CSS、单测及 APK 版本号/元数据全部同步冻结后**，执行：
     - `npm run typecheck`
     - `npm test`
     - `npm run build`
     - `npm run qa:games`（单机 900 局 + 四人联机 900 局 + Gold 12/12 + 重连 3/3，失败局号为空）
   - 确认 QA `summary.json` 时间戳严格晚于最后一个修改的源码/发布文件。
3. **版本与交付核对**：
   - 核对 `git status` 干净、提交推送至 `origin/main`，同步的 APK 版本号、`updater.ts` 默认兜底版本、SHA-256 及 `/var/www/youxian-penghu-apk/youxian-penghu.apk` 完全一致。
