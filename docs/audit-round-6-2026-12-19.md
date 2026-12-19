# 湘韵·攸县碰胡 — Round 6 最终精修与发布收官任务单（R5 细项闭环 + 对标用户视觉参考的顶级字牌美学升级 + 最终发版门禁）

日期：2026-12-19  
基线版本：v2.11.32 / Build 52（commit `cc741fc`）  
参考图本机路径（可直接查看用于视觉对标）：
- 参考图 1（《闲逸碰胡》正宗单局结算 + 长条双头字牌 + 右下角 `长按查看牌桌`）：`/var/lib/fail2ban-dashboard/tmux-home/.gemini/antigravity-cli/brain/83420790-9dc4-426b-844e-1c3a0b771117/refs/ref1.jpg`
- 参考图 2（湖南/广西正宗长字牌桌面 + 门子/弃牌细分隔线 + 爆发感金光白边 `胡` 字特效 + 极简时钟）：`/var/lib/fail2ban-dashboard/tmux-home/.gemini/antigravity-cli/brain/83420790-9dc4-426b-844e-1c3a0b771117/refs/ref2.png`

---

## 一、本轮目标（Round 6/6 收官冲刺）

前五轮已全面夯实五视口零碰撞防线（含 `320×568` 真实动作态零碰撞）、3D/2D 对齐、全栈弹窗与商业组件打磨、专业回放器与中文番型、以及语音生命周期/弱网重连/无障碍键盘体系。

本轮（最终第 6 轮）聚焦三大交付目标：
1. **板块 1：Round 5 4 项精准微修闭环（零遗留技术债）**
2. **板块 2：对标用户提供的两张正宗碰胡视觉参考图，完成画龙点睛的顶级字牌视觉与仪式感跃升**（严格保留现有国风茶楼基因、`docs/RULES.md` 暗牌零泄密、及五视口零碰撞铁律）
3. **板块 3：最终版 APK 签名发版与严格后置冻结的 `AGENTS.md` 双 900 局 QA 终验闭环**

---

## 二、板块 1：Round 5 4 项精准微修闭环（Mandatory Gate）

### R6-FIX-1：`ReplayViewerModal` 局中步真正支持 `视角：全亮` 并明确按钮文案
- **定位**：`packages/client/src/components/ReplayViewerModal.tsx:69, 316, 388`
- **现状缺陷**：
  1. `:69` 写了 `const revealAll = viewMode === 'all' && Boolean(settlement);`，仅在最后一帧（`settlement` 存在时）才翻亮对手手牌，导致终局复盘在 `0 .. last-1` 步时三家依然全暗！
  2. `:316` 在 `viewMode === 'all'` 激活金钮上显示 `'我方视角'`（按钮文案与当前高亮态相反，易混淆）。
- **修复要求**：
  1. 移除 `Boolean(settlement)` 限制：在终局复盘中，当 `viewMode === 'all'` 时，所有携带真实牌面的手牌一律翻明（仅保留本身被协议真正掩码的 `t.id < 0 || t.code === 'HIDDEN'` 为暗牌：`faceDown={viewMode === 'all' ? (t.id < 0 || t.code === 'HIDDEN') : (seat !== mySeat || Boolean(t.faceDown))}`）。
  2. 按钮文案改为明确当前态：**`视角：全亮`**（`btn-gold`） / **`视角：我方`**（`btn-wood`）。

### R6-FIX-2：断线遮罩立刻显示 `立即重连` + 托管顶栏按钮精简 + 键盘选牌放行 `<button>` 焦点
- **定位**：`packages/client/src/components/GameTableScreen.tsx:3158-3180, 3312-3344, 6071, 7023-7038`
- **修复要求**：
  1. **断线立刻可点 `立即重连`（`:7023`）**：将 `立即重连` 按钮移出 `{(disconnected || showReload) && ...}` 条件，只要 `connectionLost` 为 `true` 即刻显示 `立即重连`；仅将兜底的 `刷新页面` 按钮保留在 `disconnected || showReload` 下。
  2. **托管顶栏按钮文案精简（`:3174-3179`）**：将无分隔粘连的 8 字 `主动托管接管牌局` 收敛为清晰利落的 **`托管中 · 接管`**（接管中显示 `接管中…`，`aria-label="接管牌局"` 保持清晰），大幅改善 `390×844` 顶栏呼吸感。
  3. **桌面键盘选牌放行 `<button>` 焦点（`:3315`）**：当 `document.activeElement` 是 `INPUT` / `TEXTAREA` / `SELECT` / `contentEditable` 时仍拦截全部快捷键；但当焦点停留在普通 `<button>`（例如刚点击完单机入口、理牌或手牌槽）时，仅跳过 `Enter` / `Space`（避免与按钮原生激活冲突），**正常响应 `ArrowLeft` / `ArrowRight` 选牌与 `Escape` 关闭面板**。

### R6-FIX-3：大厅跑马灯静态边缘渐隐回归（且左侧喇叭保持 100% 不透明）
- **定位**：`packages/client/src/components/LobbyScreen.tsx:716-727`
- **现状缺陷**：
  - Round 5 将 `maskImage` 挂在了执行水平平移动画的 `.marquee-track` 上，导致渐隐遮罩跟着文字一起滚动，起不到静态视口边缘渐隐效果。
- **修复要求**：
  - 将 `maskImage` / `-webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 5%, #000 94%, transparent 100%)` 移至 `.marquee-track` 的**直接静态父容器** `<div style={{ flex: 1, minWidth: 0, overflow: 'hidden', ... }}>` 上（该容器位于左侧喇叭图标之后），既实现稳固的左右边缘柔和渐隐，又保持左侧喇叭图标 100% 清晰不透明。

---

## 三、板块 2：Round 6 核心主题 — 对标用户参考图的正宗长字牌美学与高光仪式感升级

### R6-ART-1：`TileSVG` 新增正宗双头长字牌样式 `variant="long"` 并应用于桌面当前牌与结算牌型展示
- **参考对标**：`refs/ref1.jpg`（结算区纤长象牙白双头 `坎 玖玖玖`/`碰 壹壹壹`/孤立发光胡牌 `六`）与 `refs/ref2.png`（桌心高对比竖长白牌 `贰`）
- **定位**：`packages/client/src/components/TileSVG.tsx`、`GameTableScreen.tsx:4723`、`SettlementModals.tsx`
- **实施要求**：
  1. 在 `TileSVG.tsx` 中为 `<TileSVG>` 增加可选属性 `variant?: 'standard' | 'long'`（默认 `'standard'`，保持 `TileSVGSharedDefs` 单例零重复 `<defs>`，且 **`faceDown` 严格渲染深色牌背、绝不泄露隐藏牌面**）：
     - `variant="long"` 采用正宗湖南/攸县长牌纤细比例（高宽比约 `2.2–2.5:1`），温润高亮象牙白纸底、微浮雕卡边、顶部正向 + 底部倒置双头书法大字，`二/七/十/贰/柒/拾` 用饱和朱砂红 `#c81e1e`，其余用纯正徽墨黑 `#18120e`，大小写区分克制而一眼可辨，赋予约 50ms 的极速扫读清晰度。
  2. 将 `variant="long"` 应用到两个最具视觉焦点的位置：
     - **2D 牌桌中央当前牌（`.spotlight-tile-stage`，`GameTableScreen.tsx:4723`）**：以挺拔纤长的双头长字牌呈现明摸/打出的当前牌（严格控制窄屏 `320×568` / `390×844` / `667×375` 高度与宽度，**绝不破坏已达成的五视口六项 0px 碰撞**）；
     - **单局结算弹窗（`SettlementModals.tsx`）赢家胡牌拆解与独立发光胡张**：在纤长双头长字牌门子上方展示醒目金色 `坎`/`碰`/`吃`/`顺`/`二七十`/`绞`/`将` 标签，并在右侧将胡牌张单独金框微光孤立展示（致敬 `ref1.jpg` 右侧孤立胡张 `六`）。
  3. 同步微调标准 `variant="standard"` 2D 手牌的象牙白底色亮度与字墨对比度（保持原有竹骨厚度与大小写徽识），提升移动端手牌扫读爽感。

### R6-ART-2：结算弹窗新增经典 **`长按查看牌桌`（Hold-to-Peek）** 与耀金胜利头冠升级
- **参考对标**：`refs/ref1.jpg` 右下角 `长按查看牌桌` 按钮与上方耀金 `胜利` 头冠
- **定位**：`packages/client/src/components/SettlementModals.tsx`、`packages/client/src/styles/theme.css`
- **实施要求**：
  1. 在 `RoundResultModal`（及 `FinalResultModal`）中新增直观优雅的 **`长按查看牌桌`** 按钮：
     - 按住期间（`onPointerDown` / 键盘长按 `Space`/`Enter`）平滑将结算弹窗主体与深色遮罩淡隐至近透明（如弹窗内容 `opacity: 0.04; pointerEvents: 'none'`、背景遮罩透明），同时让 `长按查看牌桌` 按钮保持低侵入微弱提示或通过全局 `window` 的 `pointerup` / `pointercancel` / `blur` / `keyup` 立即恢复 `peeking = false`——**铁律：任何手指滑出、系统打断、失焦都必须 100% 恢复弹窗可见，绝不可能卡死透明！**
  2. 升级 `RoundResultModal` 顶部胜利/流局视觉气场：为赢家胡牌强化耀金光晕头冠（`胜利` / `金榜题名`），优化赢家与其余三家分差条的主次层次，同时完整保留我们的 `本局回放` 与 `四家摊牌`。

### R6-ART-3：桌面门子与弃牌河极细分隔线 + 爆发感金光白边 `胡` 字特效 + 极简实时时钟
- **参考对标**：`refs/ref1.jpg` 右上与 `refs/ref2.png` 侧边门子/弃牌细线分隔、`refs/ref2.png` 中央耀金白边 `胡` 字 sunburst、`refs/ref2.png` 极简时间显示
- **定位**：`packages/client/src/components/GameTableScreen.tsx`、`packages/client/src/styles/theme.css`
- **实施要求**：
  1. **门子 / 弃牌河视觉分隔细线**：在桌面端/常规横屏（非窄竖屏）对家、左家、右家同时存在门子与弃牌河时，两者之间加入一条温润浅金/青玉 `1px` 渐隐细分隔线，使“落桌成型门子”与“打出的牌河”一眼区隔、节奏紧凑清爽。
  2. **爆发感金光白边 `胡` 印章特效**：升级牌桌内 `hu` / `tianhu` / `wufu` 动作 FX 表现，呈现耀金质感 + 利落白边轮廓 + 短促放射金芒脉冲（`[data-reduced-motion="true"]` 下优雅回落为清晰静态金印，绝不闪烁）。
  3. **极简实时 `HH:MM` 时钟**：在桌面/常规横屏顶部房间 HUD 胶囊内增加一枚极低调的实时本地时间 `HH:MM`（卸载时正确清理定时器；在 `<= 420px` 窄竖屏自动隐藏，确保 `320×568` 顶栏 `6px` 安全间距纹丝不动）。

---

## 四、最终发版验收标准与 `AGENTS.md` 执行纪律

1. **独立资深 UI 工程师五视口终验（Playwright 目视 + 强制 DOM 碰撞断言）**：
   - 覆盖 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375`；
   - **必检 Round 5 闭环**：
     - 回放器中间帧（`step = 0` 或非末帧）在默认 **`视角：全亮`** 下四家手牌均正面亮出，点击切换 **`视角：我方`** 后三家翻暗；
     - 托管顶栏按钮显示利落的 **`托管中 · 接管`**；
     - 焦点位于按钮时 `ArrowRight` 键盘选牌有效；
     - 大厅跑马灯静态父容器具备 `maskImage` 渐隐且左侧喇叭 100% 不透明；
   - **必检 Round 6 视觉参考对标截图**：
     - 2D 牌桌 Spotlight 双头长字牌（`variant="long"`）清晰挺拔，且在 `320×568` 含默认提示条的**真实触发操作态**下六项碰撞断言（`actionVsSelfSeat`、`actionVsLeftRightSeats`、`actionVsHandTiles`、`actionVsRightControls`、`hintVsSeats`、`lobbyCardVsDock`）全部严格为 `0`；
     - 实打单局结算弹窗：`variant="long"` 双头长字牌门子 + 独立发光胡张 + 耀金头冠 + 实测按住 **`长按查看牌桌`** 淡隐与松手 100% 恢复；
     - 桌面端门子/弃牌细分隔线、顶栏 `HH:MM` 时钟（`320px` 隐藏不挤压）、3D 牌桌正常无回归；
   - 全局 0 `pageerror`、0 `console.error`、0 React warning、0 failed request、0 视口 X/Y 溢出、`.game-orb-btn` 严格 1:1。
2. **最终版版本号、APK 与严格后置冻结全量 QA**：
   - 同步递增最终版本号（如 `v2.11.33 / Build 53`）并保持 `packages/client/android/app/build.gradle`、`packages/client/src/services/updater.ts`、`releases/{latest.json, SHA256SUMS.txt, index.html, youxian-penghu.apk}` 与 `/var/www/youxian-penghu-apk/youxian-penghu.apk` 100% 一致；
   - **在最后一个源码/样式/单测/APK 文件全部冻结后**，运行完整验证：
     - `npm run typecheck`
     - `npm test`（shared 56/56 + server 23/23 + client 单测全绿）
     - `npm run build`
     - `npm run qa:games`（单机 900 局 + 四人联机 900 局 + Gold 12/12 + 重连 3/3，失败局号为空）
   - 确认 QA 最终时间戳严格晚于全部源码、dist、APK 与发布元数据。
3. **最终交付核对**：
   - 确认 `git status` 完全干净、最终提交推送至 `origin/main`，汇报最终版本号、commit hash、APK SHA-256、UI 终验与双 900 局 QA 完整结果。
