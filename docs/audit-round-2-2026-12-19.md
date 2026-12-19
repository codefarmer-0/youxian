# 湘韵·攸县碰胡 — Round 2 深度精修任务单（R1 零碰撞闭环 + 真 3D/2D 对齐与牌桌爽感升级）

日期：2026-12-19  
基线版本：v2.11.26 / Build 46（commit `d514619`）  
稽核依据：Round 1 独立资深 UI 工程师五视口 Playwright 目视与 DOM 几何稽核 + 独立测试与源码规则稽核

---

## 一、本轮目标与硬性门槛

Round 1 已完成 `.game-action-dock` 错挂修复、`.game-orb-btn` 1:1 正圆校验、设置弹窗零单字折行、320px 顶栏防碰撞、2D 吃碰胡手牌高亮、结算门子标签区分与四家摊牌、牌局情报抽屉解封及首次轻引导。  
但在独立五视口实测与源码审查中，仍暴露出 **3 处 P0 真实碰撞**、若干 **P1/P2 功能漏洞与遗漏**，同时 3D 牌桌在核心视觉可读性与交互反馈上明显落后于 2D 牌桌。

本轮（Round 2）按以下三大板块一次性彻底闭环：
1. **R1 P0 遗留零碰撞硬门禁**（全部归零后方可过关）
2. **R1 P1/P2 源码漏洞与细节补齐**
3. **Round 2 核心主题：3D/2D 视觉与交互全面对齐 + 牌桌打击感/音效/触觉体验升级**

---

## 二、板块 1：Round 1 P0 零碰撞必改项（Mandatory Gate）

### R2-P0-1：竖屏（`390×844` / `320×568`）己方座位/门子归属与操作栏零碰撞走廊
- **现状缺陷**：
  - `packages/client/src/components/GameTableScreen.tsx:5325-5328` 在 2D 窄竖屏仍保留 `flexDirection: 'row-reverse'` + `justifyContent: 'flex-start'`，导致己方座位卡片被挤向右偏、己方 `坎·暗` 等门子紧贴最右边缘与右家门子上下贴脸。
  - `packages/client/src/styles/theme.css:262` 将窄竖屏 `.game-action-dock` 置于 `bottom: calc(max(8px, var(--safe-bottom)) + 200px) !important`，导致 `过`/`吃`/`碰` 直接压死己方座位卡片（`320×568` 实测重叠 `88×27px`，`390×844` 上 `过` 遮住己方头像与昵称）。
  - `320×568` 下操作提示气泡（如 `打出·可吃2种·余23`）左侧压挡左家座位手牌数胶囊。
- **修复要求**：
  1. 2D 与 3D 窄竖屏己方座位+门子行统一使用 `flexDirection: 'row'` + `justifyContent: 'flex-start'`（己方头像/信息卡稳居左下，己方门子紧跟其右侧分组展开，彻底远离右家门子）。
  2. 为竖屏 `.game-action-dock` 及提示气泡预留独立的**安全垂直走廊**（高于己方座位+门子行上沿、低于左右家座位与中央当前牌下沿，必要时在 `320×568` 紧凑收拢操作印章尺寸至 `52–56px`、提示气泡居中限宽且省略冗余前缀），确保操作栏及提示气泡对**己方座位、左右家座位、手牌区、当前牌**全部 **0px 碰撞**。

### R2-P0-2：短横屏（`667×375`）操作栏避让手牌与右下角触控键
- **现状缺陷**：
  - `packages/client/src/styles/theme.css:238` 的 `bottom: calc(max(6px, var(--safe-bottom)) + 62px) !important` 在 `667×375` 下使 `.game-action-dock` 直接盖住手牌上排牌张，且 `过` 按钮直接压在 `快捷表情` 按钮上。
- **修复要求**：
  - 调整短横屏（`max-height: 430px` / `667×375`）操作栏定位与布局（悬于手牌区上方安全区且避开右侧 `快捷表情` / `理牌` / 右家座位与弃牌区），实测与**手牌、`快捷表情`、`理牌`、右家座位**全部 **0px 重叠**。

### R2-P0-3：`320×568` 大厅主内容区底部被 Dock 遮挡重叠
- **现状缺陷**：
  - `packages/client/src/components/LobbyScreen.tsx:773-779` 虽增加了内边距，但 `<main>` 视口区域仍延伸至底部浮动 Dock 背后，DOM 实测 `加入好友房间` 与 Dock 重叠 `40.6×36px`、`亲友圈·茶楼` 与 Dock 重叠 `40.6×7px`，且缺少底部滚动渐隐提示。
- **修复要求**：
  - 将移动端大厅 `<main>` 的可视滚动容器底边真正收止在底部 Dock 上方（例如采用明确 Flex 列布局分离滚动区与底栏，或对滚动视口设置 `marginBottom` / 底部裁切留白），并补充柔和的底部滚动渐隐视觉提示，确保所有入口卡片可见部分与底部 Dock **0px 重叠**。

### R2-P0-4：顶部 HUD 按钮高度基线彻底统一
- **现状缺陷**：
  - 桌面与横屏顶栏中，`牌河` 为 `36px`、`托管`/圆钮为 `34px`，而 `2D`、`喜分(N)`、`AI 2.0s`、`速查` 因行内 `height`/`padding` 覆盖仍停留在 `28px`，高低不齐。
- **修复要求**：
  - 清理顶部 HUD 子按钮冲突的行内高度样式，统一桌面/常规横屏为 `34px`、窄屏（`<= 420px`）为 `32px`，同时确保所有 `.game-orb-btn` 严格保持 **1:1 正圆（`|width - height| <= 0.5px`）** 与 320px 左右分区 `>= 6px` 安全间距。

---

## 三、板块 2：Round 1 P1/P2 源码漏洞修复与遗漏补齐

### R2-P1-1：牌局情报抽屉修复 3 项体验与统计 Bug
- **定位**：`packages/client/src/components/GameTableScreen.tsx:3115-3132, 6719, 6771-6795`
- **修复要求**：
  1. **修复已见牌统计差 1 张的 Bug**：`publicSeenCounts`（`:3115-3132`）当前漏计了桌面正在决策的明牌 `state.spotlightTile`（而 `:6771` 文案写明“包含明摸牌”）。当 `state.spotlightTile` 存在且非暗牌/非 `'HIDDEN'`、且尚未进入任何玩家手牌/牌河/门子（避免按 `tile.id` 重复计数）时，将其计入已见牌统计；**严禁统计任何对手暗坎/暗扫/提暗牌或底牌**。
  2. **修复单机模式红色 `操作倒计时 0s` 误报**：`GameTableScreen.tsx:6719` 在单机不限时（`state.mode === 'offline'` 或 `turnCountdownSec <= 0`）时，改为显示沉稳的 `单机不限时 · 余牌 N`（或仅在真实倒计时 `> 0` 时显示红/金倒计时）。
  3. **优化 `已见牌统计` 网格分组**：由当前易折裂的 6 列混排改为清晰的 **两组对齐分区**：`小写（一～十）` 与 `大写（壹～拾）`（桌面 10 列或移动端 5 列×2 行），一眼扫读剩余张数。

### R2-P1-2：吃/碰/胡手牌联动高亮健壮性与全场景补全
- **定位**：`packages/client/src/components/GameTableScreen.tsx:1649, 2129, 2373, 3001-3018, 4827-4850, 5273`
- **修复要求**：
  1. 当 `showChiPicker` 关闭、`prompt` 变化或为 `null` 时，自动重置 `hoveredChiOptionId = null`，杜绝残留高亮。
  2. 补齐 `canHu` 时的关联手牌高亮：不仅匹配与 `targetTile` 同字面值的牌（碰/偎/跑/对），当 `canHu` 生效且无 `canChi` 时，同样匹配可与 `targetTile` 组成顺子、二七十、绞牌（大小写同值）的关联手牌。
  3. 为触控端多组吃/下比面板提供轻点预览或清晰搭子标注，让手机玩家提交前也能直观感知所选吃牌+下比组合会联动哪些手牌。
  4. 移除竖屏下重复的 `手牌打出` 次级标签（`GameTableScreen.tsx:2723` 及竖屏当前牌区域），避免与 `下家出牌` / `我出牌` 信息重复。

### R2-P1-3：单机首次 3 步轻引导（FirstPlayGuide）健壮性加固
- **定位**：`packages/client/src/components/GameTableScreen.tsx:1665-1677, 3100-3114, 6611-6645`
- **修复要求**：
  1. 引导弹窗开启期间屏蔽底层牌桌误触（遮罩阻断点击或牌桌 `inert`），支持 `Esc` 键与点击遮罩关闭；并在单机模式下引导开启期间暂停 AI/回合自动推进，关闭后再恢复。
  2. 若 `localStorage` 读写抛异常，使用组件/模块级内存标记兜底，避免每局 round-1 effect 反复弹出。

### R2-P1-4：结算面板黄庄摊牌、桌面门子展示与竖屏昵称防折行
- **定位**：`packages/client/src/components/SettlementModals.tsx:514-580, 620-690`
- **修复要求**：
  1. 将 `result.revealedHands?.length === 4` 的展示条件去除 `!result.isDraw` 限制，使**黄庄流局**同样支持展开“四家摊牌”复盘各家差哪张牌听胡。
  2. 在四家摊牌区域中，同时紧凑展示每家本局的桌面落牌门子 + 终局剩余手牌（严格仅在局末结算渲染）。
  3. 竖屏结算行加宽玩家名称列宽（如 `>= 48px` 并合理 `whiteSpace: 'nowrap'; textOverflow: 'ellipsis'`），避免 `攸县老 / 汤` 断成两行。

### R2-P1-5：补齐 Reduced-Motion、桌面内圈安全边距与 P2 座位/弹窗遗留精修
- **修复要求**：
  1. `packages/client/src/styles/theme.css:2490-2635`：将 `.game-hand-zone-active::before` 与 `.game-hand-zone-action::before` 纳入 `[data-reduced-motion="true"]` 与 `@media (prefers-reduced-motion: reduce)` 规则，关闭动画保留静态柔和金/玉提示。
  2. **桌面端牌桌内圈构图收拢**：在 `1280×720` / `1440×900` 牌桌为左/右/下三家落桌门子与弃牌河增加清晰内圈边距，使其稳落绿绒桌面内、不再紧贴红木雕花外框，并确保自己 `提` 4 张竖叠不紧压左下头像 `东` 徽标。
  3. **座位分数层级优化**（`GameTableScreen.tsx:1286-1291`）：将易歧义的 `0 (-40)` 升级为清晰紧凑的 `总 0 · 喜-40`（或清晰微标签分色显示总分与本局喜分，320px 窄屏保持单行不溢出）。
  4. **补齐 R1 遗留 P2 弹窗细节**（可顺手一并清理）：
     - `OfflineSetupModal`（`Modals.tsx:1942`）：将拥挤折行的 `局数醒牌` 拆分为 `对局局数` 与 `醒牌玩法` 两行，消除 `跟醒` 孤字折行。
     - `ProfileModal.tsx`：移动端整理 `保存资料` 与昵称行布局，消除右侧大块留白。
     - `LobbyScreen.tsx`：桌面端精简与底栏重复的右上角 `设置` 入口，释放顶栏呼吸感。

---

## 四、板块 3：Round 2 核心主题 — 真 3D/2D 全面对齐与牌桌爽感升级

### R2-3D-1：3D 牌桌中央当前牌（Spotlight）立体可读性与牌墩余牌铭牌
- **现状问题**（来自 `1280x720_13_table_3D.png` 实测截图）：
  - `packages/client/src/three/Table3DEngine.ts:52-55` 中 `SPOTLIGHT_TILT_X = -0.22` 使 3D 中央翻出/打出的当前牌几乎平躺且在透视下偏倒/被牌墩视觉干扰，玩家难以一眼辨认字面与红黑墨色。
  - 3D 牌桌中央牌墩缺少像 2D 一样直观的 `余 N` 浮动铭牌，玩家无法一眼看清牌墩余牌数量。
- **实施要求**：
  1. 调整 3D 中央 Spotlight 牌张的仰角、抬升高度与相机朝向（建议面向相机抬起约 `55°–65°` 的立体立姿展示，配以柔和暖金光环与明确来源标签，确保字符正向清晰、绝不穿模牌墩或 HUD）。
  2. 为 3D 牌墩增加清晰、低侵入的国风 `余 N` 铭牌（Canvas 纹理牌匾或贴合 3D 牌墩投影锚点的轻量悬浮标签），且与绿绒桌面 `攸县碰胡` 水印保持明确错位不重叠。

### R2-3D-2：打通 3D 手牌吃/碰/胡联动高亮 & 激活尘封的 3D 金龙胡牌特效
- **现状问题**：
  - `packages/client/src/three/Table3DCanvas.tsx:43, 141, 247` 与 `Table3DEngine.ts:1661` 已完整实现了 `huEffectEvent`（3D 金龙胡牌粒子与仪式特效），但 `GameTableScreen.tsx:3346-3367` 从未将 `huEffectEvent` 传入 `<Table3DCanvas>`！
  - Round 1 新增的 `actionLinkedTileIds` 仅接入了 2D 手牌，未传入 3D `Table3DCanvas` → `Hand3DController`。
- **实施要求**：
  1. 将 `actionLinkedTileIds`（及悬停/选中的选吃下比预览 ID 集）透传给 `<Table3DCanvas>` → `Table3DEngine` → `Hand3DController`，在 3D 手牌中呈现清晰的**联动微抬升 + 金玉边缘高亮光效**，实现 3D/2D 决策辅助 100% 对齐。
  2. 在 `GameTableScreen.tsx` 胡牌瞬间构造并向 `<Table3DCanvas>` 传递 `huEffectEvent`（同时在 `[data-reduced-motion="true"]` 下优雅降级），让 3D 胡牌具备真正顶级的仪式高潮表现。

### R2-3D-3：3D 落桌门子暗牌规则严格校验（零泄密）
- **定位**：`packages/client/src/three/Table3DEngine.ts` 门子渲染与 `packages/client/src/services/adapters.ts`
- **实施要求**：
  - 逐一核对 3D 牌桌中所有门子的明暗牌呈现，确保严格符合 `docs/RULES.md`：
    - `KAN`（坎）/ `SAO`（偎）：非本人视角 **3 暗**，绝不渲染隐藏字面纹理；
    - `CHOU_SAO`（臭偎）：**2 暗 + 1 明**；
    - `TI`（提）：非本人视角 **3 暗 + 1 明**（暗提/扫转提按协议明暗字段严格渲染）；
    - `PAO`（跑）/ `PENG`（碰）/ `CHI`（吃）：全明。
  - 若有不一致立即修正，并在共享/客户端测试中覆盖。

### R2-JUICE-1：轮转提示音、出牌/吃碰打击节奏与轻量触觉反馈
- **定位**：`packages/client/src/services/audio.ts`、`packages/client/src/components/GameTableScreen.tsx`
- **实施要求**：
  1. **轮转提示音**：在 `isMyTurnDiscard` 由 `false` 变为 `true` 的上升沿触发一声轻柔温润的玉磬/竹敲轮转提示音（去重，严格遵循 `muted` / `sfxEnabled` / `sfxVolume` 设置，不与吃碰播报冲突）。
  2. **牌桌操作爽感与触觉脉冲**：优化吃/碰/跑/提/胡触发时的视觉顿挫/印章弹性落印节奏，并在支持 `navigator.vibrate` 的移动设备（Android WebView/移动端浏览器）上，对重大动作（`碰`/`跑`/`提`/`胡`）与最后 3 秒倒计时提供极轻量的触觉反馈（`try/catch` 保护，且在静音或 `reduced-motion` 开启时自动跳过）。

---

## 五、严格验收标准与 `AGENTS.md` 执行纪律

1. **独立资深 UI 工程师五视口实机目视 + 强制 DOM 碰撞断言**：
   - 覆盖 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375`；
   - 自动化脚本必须**显式断言并记录**以下全部碰撞计数为 `0`：
     - `actionVsSelfSeat === 0`
     - `actionVsLeftRightSeats === 0`
     - `actionVsHandTiles === 0`
     - `actionVsRightControls === 0`（含 `快捷表情`、`理牌`）
     - `hintVsSeats === 0`
     - `lobbyCardVsDock === 0`（`320×568`、`390×844`）
     - `orbCircularDelta <= 0.5px`、顶栏按钮高度统一、Settings `wrapped === []`
     - 0 `pageerror`、0 `console.error`、0 failed request、0 视口 X/Y 溢出
   - 必须同时截取并目视审查 **3D 牌桌**（含 Spotlight 当前牌、余牌铭牌、3D 吃碰手牌联动高亮）、**情报抽屉**（单机不限时文案 + 大小写分组统计 + 明牌计入）、**黄庄/胡牌结算四家摊牌** 截图。
2. **独立测试工程师全量回归（严格遵守时间顺序）**：
   - **硬性纪律**：必须在**所有源码改动、CSS 精修、单测新增及 APK 版本号/元数据同步全部完成后**，再对最终交付版本运行：
     - `npm run typecheck`
     - `npm test`
     - `npm run build`
     - `npm run qa:games`（单机 900 局 + 四人联机 900 局 + Gold 12/12 + 重连 3/3，失败局号为空）
   - 确保 `summary.json` 的时间戳晚于仓库中最后一个被修改的源码/配置文件，杜绝“QA 跑完又改文件”的时间戳漂移。
3. **版本与交付核对**：
   - 核对 `git status` 干净、commit 推送至 `main`，若同步发布新 APK，核对 `releases/youxian-penghu.apk` 与 `/var/www/youxian-penghu-apk/youxian-penghu.apk` 的版本号、SHA-256 及元数据完全一致。
