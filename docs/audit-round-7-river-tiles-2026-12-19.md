# 湘韵·攸县碰胡 — Round 7 专项精修任务单（全端牌河牌张美学升级与双头长牌统一）

日期：2026-12-19  
基线版本：v2.11.33 / Build 53（commit `3210572`）  
目标版本：v2.11.34 / Build 54  
用户明确需求：**「牌河中的牌也做下修改」**（将全端牌河中的牌张统一升级为 Round 6 对标用户参考图 `refs/ref1.jpg` 与 `refs/ref2.png` 的高亮象牙白、正宗湖南长字牌美学风格）  
参考图本机路径：
- `/var/lib/fail2ban-dashboard/tmux-home/.gemini/antigravity-cli/brain/83420790-9dc4-426b-844e-1c3a0b771117/refs/ref1.jpg`
- `/var/lib/fail2ban-dashboard/tmux-home/.gemini/antigravity-cli/brain/83420790-9dc4-426b-844e-1c3a0b771117/refs/ref2.png`

---

## 一、专项改造内容

### R7-RIVER-1：牌桌牌河（`DiscardStrip`）与 `TileSVG` 紧凑长牌升级
- **定位**：`packages/client/src/components/TileSVG.tsx`、`packages/client/src/components/GameTableScreen.tsx:341-376, 4524, 4611, 4917, 5574, 5638`、`packages/client/src/styles/theme.css`
- **现状问题**：
  - Round 6 已将桌心当前牌（`.spotlight-tile-stage`）与结算门子升级为清亮修长的象牙白双头长字牌（`variant="long"`），但桌面四家牌河（`DiscardStrip`）、牌局情报抽屉（`四家牌河` Tab）与回放器牌河仍停留在旧的偏暗方型小牌样式，与全新长牌视觉存在割裂。
  - 当前 `DiscardStrip` 缺少对最新落河牌张的高亮标识，且桌面牌河未直观区分 `手打` 与 `明摸入河`。
- **实施要求**：
  1. **专属牌河长牌呈现**：在 `TileSVG.tsx` 中扩展支持紧凑牌河样式（例如 `variant="river"` 或对 `variant="long"` 在 `18–26px` 小宽度下做专门的笔画加粗/高对比度/紧凑双头或单头大字优化，保持 `TileSVGSharedDefs` 单例零重复 `<defs>`），呈现与 Round 6 一致的**高亮暖象牙白纸底、利落朱砂红（`二七十/贰柒拾`）与纯正徽墨黑、细腻牌边微浮雕与落桌柔和阴影**，确保在 `18–24px` 小尺寸下字形锐利、绝不发糊。
  2. **`手打` vs `明摸入河` 轻辨识 + 最新落河高亮**：
     - 在 `DiscardStrip` 中为每张落河牌提供克制优雅的来源区分（例如 `tile.source === 'draw'` 呈现清雅浅玉微角标/微底边，手打呈暖金微边，不喧宾夺主、不挤压牌面）；
     - 明确高亮**牌桌最近落河的最新一张牌**（柔和暖金脉冲/光环外框，`[data-reduced-motion="true"]` 静态高亮），让玩家余光即可锁定刚刚入河的牌张；同时保留选中手牌时的 `.same-tile-match` 同牌联动高亮。
  3. **紧凑规整牌河网格与零碰撞铁律**：
     - 参照 `ref1.jpg` / `ref2.png` 优化 `DiscardStrip` 容器的列宽、行距与微半透底托，使其排列规整紧密、与 `.meld-river-divider` 配合清晰（顺手确保 `topSeat` 的 `.meld-river-divider` 位于对家门子与对家牌河之间）；
     - **铁律**：在 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375` 五视口下，即使四家牌河累积多张牌，也必须与四家座位卡片、门子、手牌区、`.game-action-dock` 及右侧按钮保持 **0px 碰撞与 0px 溢出**。

### R7-RIVER-2：情报抽屉（`四家牌河` Tab）与回放器（`ReplayViewerModal`）牌河统一升级
- **定位**：`packages/client/src/components/GameTableScreen.tsx:6948-7025`、`packages/client/src/components/ReplayViewerModal.tsx:390-405`
- **实施要求**：
  1. 牌局情报抽屉的 `四家牌河` Tab（`GameTableScreen.tsx:6989`）同步升级为全新的高亮象牙白长牌河样式，清晰保留 `打` / `摸` 来源微标并高对比高亮最新落河牌，多牌换行齐整不溢出。
  2. 回放器 `ReplayViewerModal.tsx` 中每家的 `牌河`（`frame.discards`）同步升级为一致的高亮象牙白长牌河样式与 `摸`/`打` 标识，同时保留稳定的无冲突 React key（绝不产生 React key 警告）。

### R7-RIVER-3：3D 牌桌弃牌河视觉对齐
- **定位**：`packages/client/src/three/Table3DEngine.ts`、`packages/client/src/three/tileTextures.ts`
- **实施要求**：
  - 检查 3D 牌桌牌河贴图与排版，适度提亮牌面象牙纸底亮度、增强红黑字墨对比度并保持整齐紧密的牌河排列与最新弃牌暖金光环，使 3D 牌河与升级后的 2D 牌河质感和谐统一（严禁泄露任何暗牌信息）。

### R7-POLISH-1：两项连带长牌微修（来自 Round 6 UI 终验记录）
- **定位**：`packages/client/src/components/GameTableScreen.tsx:3702, 4751-4820`
- **实施要求**：
  1. **2D 长牌当前牌底部不遮挡**：将 `.spotlight-tile-stage` 下方的来源标签（如 `上家摸牌` / `下家出牌`）向下微移数像素至长牌底边之外，避免轻盖双头长牌底部的倒置书法字。
  2. **短横屏顶栏时钟避让 `底10`**：将 `GameTableScreen.tsx:3702` 的实时时钟显示条件由 `vp.width > 420` 调整为 `vp.width > 700`，确保 `667×375` 短横屏左侧房间胶囊的 `底10` 始终完整无裁切。

---

## 二、严格验收标准与 `AGENTS.md` 执行纪律

1. **独立资深 UI 工程师五视口 + 3D 实机目视与强制 DOM 碰撞断言**：
   - 覆盖 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375`；
   - **必检截图**：
     - 实打推进至牌桌中段（四家均有落河牌张）截取 **2D 桌面牌河**（清晰可见全新高亮象牙白长牌河、最新落河高亮、门子/牌河分隔线、当前牌底部倒置字无遮挡）及 **3D 牌桌牌河**；
     - 打开 **`四家牌河` 情报抽屉** 截图确认全新长牌河与 `打`/`摸` 清晰呈现；
     - 打开 **回放器** 截图确认回放牌河风格统一；
     - **`320×568` 真实触发操作态（含默认竖屏提示条 + 牌河有牌）**：六项碰撞断言（`actionVsSelfSeat`、`actionVsLeftRightSeats`、`actionVsHandTiles`、`actionVsRightControls`、`hintVsSeats`、`lobbyCardVsDock`）全部严格为 `0`；
     - **`667×375` 短横屏**：确认左侧 `底10` 无裁切、时钟隐藏、操作栏零碰撞；
   - 全局 0 `pageerror`、0 `console.error`、0 React warning、0 failed request、0 视口 X/Y 溢出、`.game-orb-btn` 严格 1:1。
2. **版本冻结与后置 `AGENTS.md` 全量 QA 回归**：
   - 同步递增版本号至 **v2.11.34 / Build 54**（`build.gradle`、`updater.ts`、`releases/{latest.json, SHA256SUMS.txt, index.html, youxian-penghu.apk}` 与 `/var/www/youxian-penghu-apk/` 100% 一致）；
   - 在**全部源码、样式、单测与 APK 冻结后**运行：
     - `npm run typecheck`
     - `npm test`（shared + server + client 全绿）
     - `npm run build`
     - `npm run qa:games`（单机 900 局 + 四人联机 900 局 + Gold 12/12 + 重连 3/3，失败局号为空）
   - 确保 QA 时间戳严格晚于所有最终改动文件，提交并推送至 `origin/main`（工作区干净）。
