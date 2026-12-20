# 湘韵·攸县碰胡 — Phase-2 Round 1（总第 1/6 轮）深度精修任务单

日期：2026-12-20
基线版本：v2.11.34 / Build 54（commit `a51f835`）
目标版本：v2.11.35 / Build 55
稽核依据：Phase-2 基线全栈源码审查 + 重点弹窗/结算/窄屏 Playwright 实机目视与 DOM 几何发现

---

## 一、本轮目标（Phase-2 Round 1/6）

Phase-2 基线深度排查在以往较少覆盖的移动端设置子标签、结算底栏及已见牌统计规则中捕获了 **2 处真实 P0 移动端视觉缺陷**、**1 处影响玩家判断的已见牌规则偏差**，以及 **2 处牌河视觉细节问题**。本轮（P2-Round 1）将其彻底一次性闭环。

---

## 二、P0 级移动端 UI 必改项（Mandatory Gate）

### P2R1-P0-1：重构 `SettlementActions` 5 按钮底栏为均衡两行 + 无模糊清晰“长按查看牌桌”
- **定位**：`packages/client/src/components/SettlementModals.tsx:134-195, 317, 1045, 1421`、`packages/client/src/styles/theme.css`
- **现状缺陷**（`320×568` 与 `390×844` 实机截图捕获）：
  1. 在 4 列网格中插入 `gridColumn: '1 / -1'` 的 `长按查看牌桌` 后，结算底栏被迫拆成 **3 行畸形阶梯**（高达 `175px`，占 `568px` 视口 31%），`复制战报` 右侧留出 75% 大空洞，第 3 行右侧空缺 1 格，同时 4 颗按钮文字全部折断（`复制战/报`、`本局回/放`、`返回大/厅`、`准备下/一局`），把四家分差区顶出首屏。
  2. `长按查看牌桌` 期间 `.modal-backdrop` 仍保留 `backdrop-filter: blur(...)`，导致透视出的底层牌桌发糊。
- **修复要求**：
  1. 当存在 `onPeekChange`（5 按钮或 4 按钮态）时，将 `SettlementActions` 重构为紧凑均衡的**两行布局**：
     - **第一行（轻量工具条）**：`gridTemplateColumns: '1fr 1fr'`，`minHeight: 36px`，均匀排列 **`复制战报`** | **`长按查看牌桌`**；
     - **第二行（核心主操作条）**：`gridTemplateColumns` 按可见按钮数自适应（如 3 键时 `1fr 1fr 1.35fr`，2 键时 `1fr 1.35fr`），排列 **`本局回放`**（存在时）| **`返回大厅`**（存在时）| **`准备下一局` / `再来一局`**；
     - 所有底栏按钮统一设置 `whiteSpace: 'nowrap'` 与自适应字号/内边距，保证在 **`320×568` 与 `390×844` 全部单行零折行**，且底栏总高大幅收拢、四家分差首屏清晰可见。
  2. 在 `holdPeek.peeking === true` 时同步关闭 `.modal-backdrop` 的 `backdropFilter: 'none'`（含 `WebkitBackdropFilter: 'none'`），让玩家长按查看的底层牌桌 100% 锐利清晰，松手/失焦/取消时 100% 恢复。

### P2R1-P0-2：修复 `SettingsModal` 第 2 页（`画面与牌桌`）在 `320×568` 右缘裁切 & 全面提升弹窗触控舒适度
- **定位**：`packages/client/src/components/Modals.tsx:960-1240`（`SettingsModal`、`RulesModal`、`ScoringQuickModal`）、`packages/client/src/components/ModalShell.tsx:226`、`packages/client/src/components/ProfileModal.tsx`
- **现状缺陷**（`320×568` 实机截图捕获）：
  1. `SettingsModal` Tab 2（`画面与牌桌`）的 3 张桌布皮肤选项强行单行横排，导致第 3 项 **`青花墨韵蓝`** 在 `320×568` 被弹窗右边界直接腰斩裁切（仅露出 `[色块] 青`）。
  2. 左侧设置标签在窄屏下出现孤字折行（`牌桌渲染引 / 擎`），且 Tab 2/3 中的 `保存并切换` / `测试连接` 按钮高度仅 `24px`、皮肤色块仅 `26px`，`ModalShell` 右上角关闭按钮 `✕` 在移动端仅 `29×29px`，`RulesModal` 标签仅 `28px`，点击费力；长滚动弹窗（`RulesModal`、`ScoringQuickModal`）底部无柔和渐隐滚动提示。
- **修复要求**：
  1. 将 `SettingsModal` Tab 2 的桌布皮肤选择器改为响应式换行网格（窄屏 `<= 380px` 自动换行为 2 列或自适应 `repeat(auto-fit, minmax(112px, 1fr))`），确保 **`青花墨韵蓝` 等 3 项在 `320×568` 100% 完整可见、0 裁切、0 横向溢出**。
  2. 在窄竖屏（`<= 400px`）下，将较长标签行（如 `牌桌渲染引擎`、`桌布风格`、`牌面视觉` 等）采用上下堆叠或足够宽标签列，彻底消除单字孤儿折行；将 Settings Tab 2/3 按钮（皮肤卡、`保存并切换`、`测试连接`）及 `RulesModal` 顶部标签页高度提升至 **`>= 34px`**。
  3. 将 `ModalShell` 关闭按钮 `✕`（`ModalShell.tsx:226`）移动端与桌面端统一提升为 **`>= 36×36px`（严格 1:1 正圆/正方，320px 下与标题零碰撞）**；为长内容滚动弹窗体（`ModalShell` 内容滚动区或 `RulesModal` / `ScoringQuickModal`）增加克制的底部微渐隐滚动暗示；规整 `ProfileModal` 在 `320×568` 下的底栏按钮对齐。

---

## 三、P1 级玩法规则一致性与牌河 UX 修复

### P2R1-P1-1：修复情报抽屉 `publicSeenGroups` 漏计对手 `提`（4 张）与 `臭偎`（3 张）的规则偏差
- **定位**：`packages/client/src/components/GameTableScreen.tsx:3259-3288`（对照 `packages/shared/src/tingHelper.ts:53-55` 与 `packages/shared/src/ai.ts:105-109`）
- **现状缺陷**：
  - 按 `docs/RULES.md`，对手的 `提`（3 暗 1 明）公开占满该牌面全部 **4 张**，对手的 `臭偎`（`CHOU_SAO`，2 暗 1 明）公开占满该牌面 **3 张**；共享层 `tingHelper.ts` 与 `ai.ts` 均正确按 `m.tiles.length` 计入 `4` 或 `3`。
  - 但客户端 `publicSeenGroups` 逐张跳过了所有 `faceDown` / `id < 0` 暗牌，导致对手已经 `提` 了 `伍` 时，玩家在 `已见牌统计` 中看到的竟是误导性的 **`已见 1 / 余 3`**（而听牌提示与 AI 都知道 `余 0`）！
- **修复要求**：
  1. 将 `publicSeenGroups` 的纯统计逻辑抽离至 `packages/client/src/utils/seenTiles.ts`（并配套 `seenTiles.test.ts` 纳入 `npm test`）：
     - 自己手牌、自己公开与暗牌、四家牌河、当前可见 `spotlightTile` 按 `tile.id` 去重统计；
     - 对于任何门子（含对手门子）：若门子为 `ti` / `pao` / `peng` / `chi` / `wei`（臭偎，含 `sao` 且至少有 1 张非暗/非 `'HIDDEN'` 明牌），取其可见牌 `code`，保证该门子贡献 `meld.tiles.length` 张公开计数（`ti` 计 4、`wei`/臭偎计 3，单牌面总数上限钳位 `<= 4`）；
     - **铁律（防泄密）**：对手全暗的 `kan`（3 暗）与 `sao`（3 暗，0 张可见牌）**绝不读取或猜测任何牌面，严格计 0**！
  2. 为 `seenTiles.ts` 编写单元测试（覆盖：对手 3 暗 1 明 `ti` 计 4 余 0、对手 2 暗 1 明 `wei` 计 3 余 1、对手 3 暗 `kan`/`sao` 严格计 0 不泄密、可见 `spotlightTile` 不重复计入、总数钳位 4）。

### P2R1-P1-2：牌河改为“全桌唯一最新落河牌”脉冲高亮 + 修复死掉的 `.record-river-tile` / `.replay-river-tile` CSS 选择器
- **定位**：`packages/client/src/components/GameTableScreen.tsx:341-395, 4555-4625, 4915-4925, 5570-5645, 7009`、`packages/client/src/components/ReplayViewerModal.tsx:402-418`、`packages/client/src/styles/theme.css:130-216`
- **现状缺陷**：
  1. `DiscardStrip` 当前对每个座位独立判断 `isLatest = i === visible.length - 1`，导致牌桌中局时最多 **4 个座位同时有 4 张牌河牌在闪烁脉冲**，失去“一眼锁定刚刚谁打了哪张牌入河”的焦点意义。
  2. `theme.css:162-165` 中的 `.record-river-tile .is-draw + .record-river-source::after` 与 `.replay-river-tile .is-draw + .replay-river-source::after` 是无法命中的死选择器。
- **修复要求**：
  1. 在 `GameTableScreen` 中可靠追踪**全桌唯一最新入河牌**（例如通过比对四家 `seat.discards` 增量变化 ref 记录 `{ seatIndex, tileId }`，开局/新局重置），仅将该唯一牌张标记 `.discard-river-latest` 触发暖金脉冲高亮（`[data-reduced-motion="true"]` 静态金边）；其余座位各自的末张弃牌保持干净常规态（或极轻静态区分），全桌任意时刻至多 **1** 张 `.discard-river-latest`。
  2. 给 `GameTableScreen.tsx:7009` 的 `.record-river-tile` 与 `ReplayViewerModal.tsx:402` 的 `.replay-river-tile` 添加 `data-river-source={source}`，将 `theme.css:162-165` 修正为干净命中的 `.record-river-tile[data-river-source="draw"]::after, .replay-river-tile[data-river-source="draw"]::after`。

---

## 四、严格验收标准与 `AGENTS.md` 执行纪律

1. **单元测试**：
   - `npm test` 全部通过（`shared` 56/56、`server` 23/23、`client` 新增 `seenTiles.test.ts` 与既有 `replayStats.test.ts` 全绿）。
2. **独立资深 UI 工程师五视口 + 3D 实机目视与强制 DOM 断言**：
   - 覆盖 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375`；
   - **必检截图与断言**：
     - `320×568` 与 `390×844` `RoundResultModal`：均衡两行底栏、5 颗按钮 **0 折行**、四家分差清晰可见、按住 `长按查看牌桌` 时底层牌桌**无 blur 模糊**且松手 100% 恢复；
     - `320×568` `SettingsModal` Tab 2（`画面与牌桌`）：**`青花墨韵蓝` 100% 完整可见无右缘裁切**、`牌桌渲染引擎` 无孤字折行、按钮高度 `>= 34px`；
     - `RulesModal` / `ScoringQuickModal` / `ProfileModal`：`✕` 关闭钮 `>= 36×36px`（1:1）、滚动底部柔和渐隐、320px 底栏规整；
     - 中局多座位牌河 2D 桌面：全桌 `.discard-river-latest` 数量严格 `<= 1`；
     - `320×568` 真实触发操作态（含默认提示条）：六项碰撞断言全部严格为 `0`；
   - 全局 0 `pageerror`、0 `console.error`、0 React warning、0 failed request、0 视口 X/Y 溢出。
3. **版本冻结与后置 `AGENTS.md` 全量 QA 回归**：
   - 同步递增版本至 **v2.11.35 / Build 55**（`build.gradle`、`updater.ts`、`releases/{latest.json, SHA256SUMS.txt, index.html, youxian-penghu.apk}` 与 `/var/www/youxian-penghu-apk/` 100% 一致）；
   - 在**全部源码、样式、单测与 APK 冻结后**运行：
     - `npm run typecheck`
     - `npm test`
     - `npm run build`
     - `npm run qa:games`（单机 900 局 + 四人联机 900 局 + Gold 12/12 + 重连 3/3，失败局号为空）
   - 确认 QA 时间戳严格晚于所有最终改动文件，提交并推送至 `origin/main`（工作区干净）。
