# 湘韵·攸县碰胡 — Phase-2 Round 2（总第 2/6 轮）深度精修任务单（`seenTiles` 回归闭环 + AI 实力与共享听牌规则精准化）

日期：2026-12-20  
基线版本：v2.11.35 / Build 55（commit `e462947`）  
目标版本：v2.11.36 / Build 56  
稽核依据：Phase-2 Round 1 独立代码与 UI 审查 + 共享层 AI/听牌引擎深度排查

---

## 一、本轮目标（Phase-2 Round 2/6）

Phase-2 Round 1 已 10/10 修复 `320×568` / `390×844` 结算均衡两行底栏、无模糊清晰 `长按查看牌桌`、`320×568` 设置 Tab 2 `青花墨韵蓝` 零裁切、`ModalShell` `36×36px` 关闭钮及全桌唯一 `.discard-river-latest` 牌河高亮。

本轮（P2-Round 2）聚焦两大高价值工程目标：
1. **板块 1（必改回归）**：立即修复 `seenTiles.ts` 对手 `CHI`（吃）门子误把 3 张不同牌全算到第 1 张牌上的严重统计回归 + 两项顺手小清理；
2. **板块 2（核心主题）**：全面升级共享层 AI 防守/进攻判断精度与 `tingHelper.ts` 听牌算分准确性，让单机与联机托管 AI 在标准《闲逸碰胡》规则下更专业、更少犯低级失误，并补全确定性单元测试。

---

## 二、板块 1：P2-Round 1 `seenTiles` 回归必改与微清理（Mandatory Gate）

### P2R2-FIX-1：【高危统计回归】修复 `seenTiles.ts` 对手 `CHI` / `PENG` / `PAO` 门子计牌错误
- **定位**：`packages/client/src/utils/seenTiles.ts:21, 64-81`、`packages/client/src/utils/seenTiles.test.ts`
- **现状缺陷**：
  - `EXPOSED_MELDS` 包含了 `'chi'`，而 `:67-80` 对所有命中门子只取**第一张** `visibleTile = meld.tiles.find(isReadableTile)`，并把 `meld.tiles.length`（`3`）全部加到这**单张牌的 `code`** 上！
  - 结果：当对手吃出一组 `[一, 二, 三]`、`[二, 七, 十]` 或 `[五, 五, 伍]` 时，`buildPublicSeenGroups` 会把 **`一` 误算成 3 张**，而 **`二` 与 `三` 误算成 0 张**！同时对 `peng`/`pao` 也漏将第 2–4 张可见牌 `id` 记入 `seenIds`。
- **修复要求**：
  1. 对于 **`meld.type === 'chi'`** 或 **全明门子（`meld.tiles.every(isReadableTile)`，涵盖 `chi`、`peng`、`pao` 及全明展开）**，逐张调用 `meld.tiles.forEach(addTile)`（每张牌按各自真实 `code` 计 1 张，并把每张可见 `tile.id` 正确写入 `seenIds`）。
  2. 单一 `code` 补齐 `groupSize = meld.tiles.length` 规则**仅**应用于部分暗牌的同牌门子（`ti` 3 暗 1 明计 4、`wei`/臭偎及混合 `sao` 2 暗 1 明计 3），并确保将其中所有可读牌 `id` 写入 `seenIds`、单牌面总数钳位 `<= 4`。
  3. **防泄密铁律不变**：对手全暗的 3 暗 `kan` 与 3 暗 `sao`（0 张可见牌）**严格计 0，绝不读取任何隐藏牌面**。
  4. 在 `packages/client/src/utils/seenTiles.test.ts` 补齐全面回归单测：覆盖对手 `chi` 顺子 `[一, 二, 三]`、二七十 `[二, 七, 十]`、绞牌 `[五, 五, 伍]`、`peng`、`pao`、`ti`（3 暗 1 明 = 4）、`wei`（2 暗 1 明 = 3）、以及 3 暗 `kan`/`sao`（0）。

### P2R2-FIX-2：两项 P2-Round 1 顺手微清理
- **实施要求**：
  1. `packages/client/src/components/GameTableScreen.tsx:1709-1730`：从牌河监听 `useEffect` 依赖数组中移除 `latestRiverTileKey`（改用函数式更新 `setLatestRiverTileKey(prev => ...)`），消除每次入河后的多余二次 effect 执行。
  2. `packages/client/src/components/Modals.tsx`（`SettingsModal`）：将 Tab 2 中残余高度为 `28px` 的 `完整动效` / `精简省电` 切换胶囊高度统一提升至 `34px`，与同页所有按钮保持完全一致的移动端触控舒适度。

---

## 三、板块 2：Phase-2 Round 2 核心主题 — AI 实力与共享听牌规则精准化

### P2R2-AI-1：按 `ctx.config.enableRedBlackHu` 门控 AI 红胡/黑胡追牌与红牌危险评估
- **定位**：`packages/shared/src/ai.ts:86-92, 865-875, 986-999`
- **现状缺陷**：
  - 标准《闲逸碰胡》默认配置为 `DEFAULT_ROOM_CONFIG.enableRedBlackHu === false`（不计红胡/黑胡翻倍）。
  - 但 `HARD` AI 在 `evaluateHand`（`:986-999`）中**无条件**对 `totalRed >= 7` 加 `+55..+100+` 分、对 `totalRed === 0` 加 `+68` 分（冲黑胡），并在 `computeOpponentThreat`（`:90`）与 `computeDiscardDangerScore`（`:865`）中无条件对 `opp.visibleRedCount >= 5` 增加威胁与红牌点炮危险分！这导致默认规则下 `HARD` AI 会为了 0 分的“幻影红/黑胡”强拆好搭子、延误听牌！
- **修复要求**：
  - 将 `computeOpponentThreat`（`:90`）、`computeDiscardDangerScore`（`:865`）及 `evaluateHand`（`:986-999`）中的所有红胡/黑胡进攻加分与红牌危险评估严格门控在 `if (ctx.config.enableRedBlackHu)` 之下。当 `enableRedBlackHu === false` 时绝不追空头红/黑胡；当房间显式开启 `enableRedBlackHu === true` 时保持原有强势追红/防红策略。

### P2R2-AI-2：补齐 AI 对 `双龙`（40 倍即胡）的防守感知与局中双龙听牌估值
- **定位**：`packages/shared/src/ai.ts:813-895, 913-960`
- **现状缺陷**：
  - 当 `ctx.config.autoWinSpecialHand === true`（默认开启）时，任何玩家只要凑齐第 2 组 `提/跑` 立即触发 40 倍 `双龙` 终局！
  - 当前 `computeDiscardDangerScore`（`:813-895`）对已有 `opp.tiPaoCount >= 1` 的对手**没有额外增加双龙点炮危险度**（尤其是对手桌上已明牌有 `PENG` / `CHOU_SAO` 的同 `code` 生张，打出直接送对手明跑成双龙 40×！）；同时 `evaluateHand`（`:941`）仅在 `shRes.shanten === 0` 时调用听牌估值，未对自身已 `tiPaoCount >= 1` 且手中握有暗坎/桌上有扫或碰（差 1 张即成双龙）给予针对性进攻留牌价值。
- **修复要求**：
  1. 在 `computeDiscardDangerScore` 中，当 `ctx.config.autoWinSpecialHand` 为真且某对手 `opp.tiPaoCount >= 1` 时：
     - 若待出牌 `code` 与该对手公开的 `PENG` / `CHOU_SAO`（可见牌）相同，大幅增加点炮危险分（直接送对手跑成双龙）；
     - 若待出牌为剩余未见张数高（`unseen >= 2`）的活张且该对手有暗坎/暗扫风险，适度抬高防守危险分，优先安全熟张过牌。
  2. 在 `evaluateHand`（`NORMAL`/`HARD`）中，当 `ctx.config.autoWinSpecialHand` 为真且自身 `tiPaoCount >= 1` 时，识别并保护距离第 2 组 4 张仅差 1 张的潜在双龙搭子（手里 3 张同牌或桌面已有 `SAO`/`CHOU_SAO`/`PENG` 且该牌仍有未见活张），即便常规平胡向听 `shRes.shanten > 0` 也不轻易拆毁冲双龙的 3 张同牌。

### P2R2-AI-3：修复 AI 拆对进张 `PING_HU` 听牌遗漏 & `tingHelper.ts` `winSource` 算分精度
- **定位**：`packages/shared/src/ai.ts:733`、`packages/shared/src/tingHelper.ts:209-219`
- **现状缺陷**：
  1. `ai.ts:733` 在 `evaluateTenpaiHand` 中仅检查 `if (handCounts[c] === 3 || tableSaoCodes.has(code))`（对比 `tingHelper.ts:174` 的 `handCounts[c] >= 2 || tableSaoCodes.has(code)`），导致 AI 漏算对手打出某张牌后**拆对成顺/二七十/绞牌平胡**的有效听口！
  2. `tingHelper.ts:209-219` 在 `pickBestHuCandidate` 中把 `selfCandidates` 与 `otherCandidates` 合并后统一硬编码传 `winSource: 'DECK'`，导致仅靠对手点炮（`DISCARD`）才能胡的听口被错误按 `DECK`（自摸/明摸）计算 `maxPoints` 与番型提示！
- **修复要求**：
  1. 将 `ai.ts:733` 修正为 `if (handCounts[c] >= 2 || tableSaoCodes.has(code))`，与 `tingHelper.ts:174` 严格对齐。
  2. 在 `tingHelper.ts:209-219` 分别按真实来源评估 `selfCandidates`（`winSource: 'DECK'`）与 `otherCandidates`（`winSource: 'DISCARD'`），择真实更高分与正确番型作为听牌提示结果（不改变任何既有合法胡牌判定，仅提升 `maxPoints` 与提示精准度）。

### P2R2-TEST-1：补充共享层确定性单元测试并核验 AI 梯度
- **定位**：`packages/shared/src/engine.test.ts`（或独立 `packages/shared/src/ai.test.ts` 接入 `npm test`）
- **要求**：
  - 新增覆盖以下 4 项的确定性单元测试：
    1. `HARD` AI 在 `enableRedBlackHu: false` 时不因幻影红/黑胡加分而错弃听牌，而在 `enableRedBlackHu: true` 时正确重视红/黑胡；
    2. 对手 `tiPaoCount >= 1` 且 `autoWinSpecialHand: true` 时，AI 避开直接送对手明跑成 `双龙` 的危险牌；
    3. AI 正确识别拆对进张形成 `PING_HU` 的听牌价值；
    4. `tingHelper` 对 `DISCARD`-only 与 `DECK` 听口分别使用准确 `winSource` 计算 `maxPoints`；
  - 确认现有 `packages/shared` 与 `packages/server` 及 `packages/client` 全部单测 100% 通过。

---

## 四、严格验收标准与 `AGENTS.md` 执行纪律

1. **全量单测与构建**：
   - `npm run typecheck` 通过；
   - `npm test` 全绿（`shared` 含新增 AI/tingHelper 单测、`server` 23/23、`client` 含扩展后的 `seenTiles.test.ts` 对手 `chi`/`peng`/`pao`/`ti`/`wei`/`kan`/`sao` 全覆盖）；
   - `npm run build` 通过。
2. **独立资深 UI 工程师快速五视口复核**：
   - 覆盖 `1440×900`、`1280×720`、`390×844`、`320×568`、`667×375`；
   - 确认 Settings Tab 2 `完整动效`/`精简省电` 胶囊高度 `>= 34px`、`青花墨韵蓝` 零裁切、中局对手有 `吃` 门子时情报抽屉 `已见牌统计` 准确、真实 `320×568` 操作态六项碰撞继续为 `0`、0 console/page/React 错误与 0 溢出。
3. **版本冻结与后置 `AGENTS.md` 全量 QA 回归**：
   - 同步递增版本至 **v2.11.36 / Build 56**（`build.gradle`、`updater.ts`、`releases/{latest.json, SHA256SUMS.txt, index.html, youxian-penghu.apk}` 与 `/var/www/youxian-penghu-apk/` 100% 一致）；
   - **在全部源码、单测、样式与 APK 冻结后**运行 `npm run typecheck`、`npm test`、`npm run build` 与 `npm run qa:games`（单机 900 局 + 四人联机 900 局 + Gold 12/12 + 重连 3/3，失败局号为空），确认 QA 时间戳严格晚于全部最终文件，提交并推送至 `origin/main`（工作区干净）。
