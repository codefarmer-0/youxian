# 湘韵·攸县碰胡 — Round 4 深度精修任务单（R3 残留视觉与 ModalShell 闭环 + 结算/终局总结/专业回放复盘体验跃升）

日期：2026-12-19  
基线版本：v2.11.30 / Build 50（commit `69f2bcc`）  
稽核依据：Round 3 独立资深 UI 工程师五视口（含 3D 实机截图与真实 `320×568` 操作态）Playwright 目视与 DOM 几何稽核 + 独立测试与源码审查

---

## 一、本轮目标

Round 3 已全面交付 3D Spotlight 正向立姿、牌墩 `余 N` 铭牌避让水印、3D 关联手牌暖金立边高光、大厅单设置入口与 `34×34px` 正圆按钮、`OfflineSetupModal` 两行拆列、`ProfileModal` 满宽按钮、`LoginScreen` Enter 提交与 `aria-label`、SeatPlate `总 0 喜-40` 清晰层级，以及严格后置冻结的 900+900 QA 闭环。

同时，独立视觉与代码稽核发现 3 项必须立即关闭的 Round 3 残留问题（商城精选横卡角标遮挡金额、`ModalShell` 单次按 `Escape` 触发两次 `onClose`、`320×568` 真实操作态下无门子右家下坠轻擦 `过` 及己方门子顺序错位）。

本轮（Round 4）分为两大板块：
1. **板块 1：Round 3 残留必改闭环（Mandatory Gate）**
2. **板块 2：Round 4 核心主题 — 单局结算、整场总结算、专业牌局回放器与战绩复盘体系全面升级**

---

## 二、板块 1：Round 3 残留必改闭环（Mandatory Gate）

### R4-FIX-1：商城精选横卡角标重叠与货币断字彻底修复
- **现状缺陷**（`390×844` 与 `320×568` 实机截图捕获）：
  1. `packages/client/src/components/CommercialModals.tsx:460-590` 中，精选横卡 `单机组合礼盒` 的红色绝对定位角标 `组合礼包` 直接盖在 `+120 元宝` 上（渲染成 `+3.0万 [组合礼包]宝`）；`320×568` 下 `+3.0万` 与 `单机组合礼盒` 标题碰撞且 `元宝` 溢出卡片右缘。
  2. `CommercialModals.tsx:460` 将 `featuredBundle` 限定在 `offline && isNarrowShop && item.category === 'bundle'`，导致联机模式双列奇数商品末尾仍遗留空洞。
  3. `CommercialModals.tsx:576` 对外层奖励容器写了 `flexWrap: 'nowrap'`，而在 `茶客金币袋` 等描述文本中 `立享 12,000 金 / 币` 依然在 `金` 与 `币` 之间词中断行。
- **修复要求**：
  1. 将奇数末尾项跨整行精选卡规则推广至单机与联机双列窄屏（如 `isNarrowShop && filtered.length % 2 === 1 && idx === filtered.length - 1`）。
  2. 精选横卡改为清晰无重叠的**双区/双行流式布局**（例如上行：图标 + 标题 + **行内紧邻的 `组合礼包` 标签**，绝不使用 `position: absolute` 压在奖励区上；下行或右区：奖励项与购买按钮留足间距），奖励外层容器使用 `flexWrap: 'wrap'`，每个独立币种单元（如 `+3.0万金币`、`+120 元宝`、`12,000 金币`）使用 `whiteSpace: 'nowrap'`；同时处理商品描述中的 `12,000 金币` 等数字+币种词组（如通过不换行 span 或 `\u2060` 粘连），确保 `390×844` 与 `320×568` **0 重叠、0 溢出、0 `金 / 币` 断字**。

### R4-FIX-2：`ModalShell` 按一次 `Escape` 重复触发两次 `onClose()` Bug 修复
- **定位**：`packages/client/src/components/ModalShell.tsx:58-91, 103`
- **现状缺陷**：
  - `ModalShell` 同时挂载了 `window` `keydown`（受 `modalStack` 顶层保护）与 `<div role="dialog" onKeyDown={handleDialogKeyDown}>`（未检查 `modalStack`）。在 React 18 中，合成事件的 `e.stopPropagation()` 无法阻止原生事件冒泡到 `window`，导致焦点在弹窗内按一次 `Escape` 会连续执行两次 `onCloseRef.current()`（在嵌套弹窗或有二次确认状态切换时会误关两层或引发竞态）。
- **修复要求**：
  - 删除重复的 `handleDialogKeyDown` 与 `onKeyDown={handleDialogKeyDown}`，仅保留 `modalStack` 顶层保护的单一 `window` `keydown` 监听，并在匹配 `Escape` 时调用 `e.preventDefault(); e.stopImmediatePropagation(); onCloseRef.current();`。

### R4-FIX-3：`320×568` 真实操作态右家下坠轻擦 `过` & 窄竖屏己方门子顺序纠偏
- **定位**：`packages/client/src/components/GameTableScreen.tsx`（左右家竖屏列与己方座位+门子行）
- **现状缺陷**（`320×568` 真实操作态实测捕获）：
  1. 当右家暂无落桌门子、左家有门子时，竖屏侧边座位列因垂直居中（`alignItems/justifyContent: 'center'`）使右家卡片下移，导致 `过` 按钮与右家 `总 0` 重叠 `26.2×11.7px`。
  2. 窄竖屏底部己方行中，己方门子（`坎·暗`）在 DOM 中排在己方 `SeatPlate` 之前，导致 `坎·暗` 落在 `东 攸县单机客` 左侧、紧挨左家门子正下方。
- **修复要求**：
  1. 竖屏左右两家座位列改为**顶部对齐（`justifyContent: 'flex-start'`，配合恰当顶部留白避开顶部对家）**，使左右家座位高度恒定不随门子有无而下坠进入操作走廊。
  2. 窄竖屏己方信息行中，将己方 `<SeatPlate>` 渲染在己方门子容器**之前**（`flexDirection: 'row'`），确保 `东 攸县单机客` 稳居左下角、`坎·暗` 等己方门子从其右侧自然展开，彻底远离左家与右家门子。
  3. 必须在 `320×568` 含默认“建议横屏”提示横幅的**真实触发操作态**（非人工注入 DOM）下实测确认 `actionVsRightSeat === 0`、`actionVsLeftSeat === 0`、`actionVsSelfSeat === 0`、`actionVsHandTiles === 0`、`hintVsSeats === 0`。

### R4-FIX-4：三项小细节视觉收口
- **实施要求**：
  1. **3D 手牌开启时隐藏 2D 呼吸光条**：`GameTableScreen.tsx` / `theme.css` 在 `isHand3D` 生效时不再给手牌区叠加 `.game-hand-zone-active::before` / `.game-hand-zone-action::before`（当前该 2D 青金横线会横穿较高的 3D 手牌中部）。
  2. **桌面端绿绒内圈真实留白**：`GameTableScreen.tsx` / `theme.css` 对桌面大屏（`>= 1200px`）的四家座位与门子外层容器真正增加绿绒内缩留白（不再仅绘制 1px 装饰框），让座位卡片与落桌门子稳落绿绒桌面内、与红木雕花边框保持舒适呼吸感，同时确保己方 4 张竖叠 `提` 与左下 `东` 徽标留有清晰间隔。
  3. **大厅跑马灯左侧喇叭图标去暗**：`packages/client/src/components/LobbyScreen.tsx:708-725` 移除外层整条跑马灯栏（包含左侧喇叭图标）的 `maskImage`，仅保留在内层 `.marquee-track` 滚动文字包裹容器上，让喇叭图标保持 100% 不透明清晰。

---

## 三、板块 2：Round 4 核心主题 — 结算、整场总结算、专业回放器与战绩复盘体验跃升

### R4-REPLAY-1：结算弹窗一键直达“本局回放”
- **定位**：`packages/client/src/components/SettlementModals.tsx`、`packages/client/src/App.tsx`
- **现状痛点**：
  - 玩家刚经历一局精彩天胡、五福、点炮或黄庄后，想立刻复盘刚打完的那一局，当前必须退出对局回大厅再进历史战绩里翻找。
- **实施要求**：
  1. 在 `RoundResultModal`（及 `FinalResultModal` 的单局/终局回顾中）新增清晰的 **`本局回放`** 入口按钮（当存在本局回放记录/帧数据时显示）。
  2. 点击后直接以当前局回放打开 `ReplayViewerModal`；关闭回放器后平滑回到结算弹窗，**不中断房间准备流程、不丢失“继续下一局 / 再来一局”状态**。

### R4-REPLAY-2：专业级回放器（ReplayViewerModal）核心体验与 React Key Bug 修复
- **定位**：`packages/client/src/components/ReplayViewerModal.tsx`
- **实施要求**：
  1. **修复 React 重复 key 告警**：`ReplayViewerModal.tsx:327, 332, 339` 对手牌、门子牌、弃牌使用 `key={t.id}`，当存在多张暗牌（`id === -1`）时会触发 React 重复 key 警告与复用错位；统一改为稳定组合 key（如 ``key={`${seat}-hand-${hi}-${t.id}`}``、``key={`${seat}-meld-${mi}-${ti}-${t.id}`}``、``key={`${seat}-disc-${di}-${t.id}`}``）。
  2. **高效播控栏**：
     - 补齐 **`Space` 键播放/暂停**（当焦点在 `input`/`textarea`/`select`/`button` 内时正确放行避免误触，保留左右方向键步进）；
     - 将倍速切换升级为清晰的 **4 档倍速（`0.5×` / `1×` / `2×` / `4×`）**；
     - 在进度条上方自动从当前局回放帧中提取 **关键事件快捷跳转标签（Chapter Chips）**：如 `开局`、`碰/跑/提`、`三大/四清/报警`、`胡牌/结算`（仅显示本局实际出现的节点，点击一键跳至对应帧并高亮当前所在节点），告别连点几十次“下一步”。
  3. **当前步骤聚光灯摘要与复盘视角切换**：
     - 顶部提供清晰紧凑的**当前步聚光灯卡**：突出显示当前操作座位、动作徽标（摸/打/吃/碰/偎/臭偎/跑/提/胡/报警）、对应牌张视觉预览与当前牌墩余牌数；
     - 当回放数据包含各家手牌时，提供 **`全亮复盘` / `我方视角`** 切换开关（单机与终局公开回放支持上帝视角一键看穿四家听牌博弈，同时也可切回自己当时视角复盘决策）。
  4. **战绩列表筛选与生涯概览条**：
     - 在回放/战绩列表顶部增加紧凑的 **筛选胶囊**（`全部` / `单机` / `联机` / `仅胜局` / `大牌`）；
     - 增加一行高信息密度的 **生涯战绩概览条**（已记录场次、胜率、单局最高净胜分、最高频/最高番胡牌类型），让历史战绩从“流水账”升级为真正的竞技复盘档案。

### R4-SETTLE-1：单局结算一致性与整场总结算（FinalResultModal）逐局战况表升级
- **定位**：`packages/client/src/components/SettlementModals.tsx:565-590, 946-1120`
- **实施要求**：
  1. **门子标签渲染统一**：`SettlementModals.tsx:578` 四家摊牌的桌面门子标签改为优先读取 `meld.label || MELD_NAMES[meld.type] || meld.type`（与赢家胡牌拆解区 `:329` 保持 100% 一致）。
  2. **`FinalResultModal` 逐局战况表与荣誉徽章**：
     - 在整场总结算弹窗中新增可展开/收起的 **“逐局战况表（第 1～N 局）”**（当整场摘要提供逐局数据时展示：每局赢家/黄庄标识、主胡牌型、四家当局限分盈亏，并支持直接点选进入对应局回放）；
     - 为整场结算玩家卡补充清晰不臃肿的荣誉标签（如 `大赢家`、`胡牌最多` 等基于真实统计的称号），提升好友局战后分享与复盘氛围；
     - 全面验证 `RoundResultModal`（含黄庄流局保留喜分 + 四家摊牌）与 `FinalResultModal` 在 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375` 下的零溢出、零折行、舒适滚动与触控体验。

---

## 四、严格验收标准与 `AGENTS.md` 执行纪律

1. **独立资深 UI 工程师五视口实机目视 + 强制 DOM 碰撞断言**：
   - 覆盖 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375`；
   - **必检 R3 残留修复截图与断言**：
     - 商城（`390×844`、`320×568`）：精选横卡 `组合礼包` 角标与 `+120 元宝`/标题 **0px 重叠**、无溢出、无 `金 / 币` 断字；
     - `320×568` **真实触发操作态（含默认竖屏提示横幅）**：六项碰撞断言（`actionVsSelfSeat`、`actionVsLeftRightSeats`、`actionVsHandTiles`、`actionVsRightControls`、`hintVsSeats`、`lobbyCardVsDock`）全部严格为 `0`，且己方 `坎·暗` 位于 `东 攸县单机客` 右侧；
     - 3D 牌桌手牌区无横穿 3D 牌体的 2D 光线；桌面端座位/门子有清晰绿绒内圈留白；大厅喇叭图标无渐隐发灰；
     - `ModalShell` 单次按 `Escape` 仅触发 1 次 `onClose`（可通过单测或 Playwright 嵌套弹窗实测验证）。
   - **必检 Round 4 核心截图**：
     - `RoundResultModal`（含 `本局回放` 按钮、四家摊牌含桌面门子、黄庄态）；
     - `FinalResultModal`（含逐局战况表与荣誉徽章）；
     - `ReplayViewerModal`（筛选胶囊 + 生涯概览条 + 关键事件跳转标签 + 4 档倍速 + `Space` 播放暂停 + 视角切换 + 0 React key warning）；
   - 全局 0 `pageerror`、0 `console.error`、0 failed request、0 视口 X/Y 溢出。
2. **独立测试工程师后置冻结全量回归**：
   - 在**所有源码、CSS、单测及 APK 版本号/元数据全部同步冻结后**，执行：
     - `npm run typecheck`
     - `npm test`（如有回放章节提取/统计纯函数，补充对应单测）
     - `npm run build`
     - `npm run qa:games`（单机 900 局 + 四人联机 900 局 + Gold 12/12 + 重连 3/3，失败局号为空）
   - 确认 QA `summary.json` 时间戳严格晚于最后一个修改的源码/发布文件。
3. **版本与交付核对**：
   - 核对 `git status` 干净、提交推送至 `origin/main`，同步的 APK 版本号、`updater.ts` 默认兜底版本、SHA-256 及 `/var/www/youxian-penghu-apk/youxian-penghu.apk` 完全一致。
