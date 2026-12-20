# 攸县碰胡 Phase-3 Round 2/6 深度精修任务单（2026-12-20）

- **基线提交**：`3316904`（Phase-3 Round 1，v2.11.41 / Build 61）
- **目标版本**：`v2.11.42 / Build 62`
- **本轮主线**：中国时区（`UTC+8`）前后端全链路统一 + 亲友圈默认配置清洗与建圈上限 + Apache 友好反代 IP 顺序与身份证历法校验 + `ModalShell` 关窗圆钮防遮挡（一举清零 4 个联机弹窗重叠）
- **协作分工**：严格遵守仓库 `AGENTS.md`——主工程师负责修复、构建与集成；指派独立资深 UI 工程师实测验证 4 个联机弹窗与五视口零回归；指派独立测试工程师在**源码、发布元数据与 APK 全部冻结之后**执行 `npm run typecheck`、`npm test`、`npm run build`、`npm run qa:games`（单机 900 + 四人联机 900 + Gold 12 + 重连 3），并将 `summary.json` 及逐局目录持久化留存于 `qa-baseline-20261220/final-qa/`。

---

## 一、[P1 正确性 · 前后端联动] 统一中国标准时间（`UTC+8`）每日刷新与未成年人合规窗口

### 1.1 服务端零宿主机时区依赖工具 + 经济/合规接入
- **定位**：`packages/server/src/services/economyService.ts:156-162`、`packages/server/src/services/authService.ts:104-106, 518-524`。
- **根因**：生产服务器系统时区为 `UTC +0000`：
  1. `economyService.ts:rewardDates()` 使用 UTC `toISOString().slice(0, 10)`，导致中国玩家的每日签到（`daily_checkins`）与破产补助（`bankruptcy_claims`）在**北京时间 08:00**而非 **00:00** 刷新；
  2. `authService.ts:todayStr()` 同样使用 UTC 日期，且 `getComplianceStatus`（`:518-522`）按宿主机 UTC 时钟调用 `nowDate.getDay()` 与 `nowDate.getHours() === 20`，把法定周五–周日 `20:00–21:00` 窗口错误开在了**北京时间 04:00–05:00**！
- **修复要求**：
  - 新增纯函数工具（例如 `packages/server/src/utils/chinaTime.ts`，导出 `getChinaDateInfo(nowMs = Date.now())` 与 `getChinaDateStr(nowMs = Date.now())`）：
    - 基于 `const shifted = new Date(nowMs + 8 * 3600_000)` + `getUTCFullYear()` / `getUTCMonth()` / `getUTCDate()` / `getUTCDay()` / `getUTCHours()` 计算北京时间 `today`（`YYYY-MM-DD`）、`yesterday`（`nowMs - 86400_000` 对应的北京日期）、`dayOfWeek`（0–6）、`hour`（0–23）与 `year`/`month`/`day`，完全免疫宿主机 `TZ=UTC` 或其他时区；
  - `economyService.ts` 的 `rewardDates(nowMs?)` 改用 `getChinaDateInfo(nowMs)`；
  - `authService.ts` 的 `todayStr(nowMs?)`、未成年人合规窗口（周五/周六/周日 `hour === 20`）以及 `parseChineseIdCard` 的当前年月日/年龄计算统一改用 `getChinaDateInfo(nowMs)`（同时允许向合规检查注入可选 `nowMs` 便于确定性单测）。

### 1.2 客户端同步刷新文案与自动刷新定时器（`packages/client/src/App.tsx:565-576`）
- **定位**：`packages/client/src/App.tsx:566` 与 `:572`。
- **修复要求**：
  - 将 `resetLabel` 从 `'北京时间 08:00 刷新'` 更新为 **`'北京时间 00:00 刷新'`**（同步作用于 `SignInModal` 与 `ReliefModal`）；
  - 同步修正 `:572` 联机模式自动刷新定时器：不再在 `next.setUTCHours(24, 0, 0, 0)`（北京时间 08:00）触发，改为计算下一个**北京时间 00:00**（即下一个 `UTC+8` 零点，毫秒公式 `const chinaDayMs = 86_400_000; const offsetMs = 8 * 3_600_000; const nextChinaMidnightMs = (Math.floor((Date.now() + offsetMs) / chinaDayMs) + 1) * chinaDayMs - offsetMs;`），前后端完全严丝合缝！

---

## 二、[P1 数据完整性] 亲友圈默认配置清洗与单用户建圈上限

- **定位**：`packages/server/src/services/clubService.ts:26-85`（对照 `packages/server/src/game/roomManager.ts:403-425`）。
- **根因**：`createClub()` 直接展开 raw `defaultConfig` 持久化进 `clubs.default_rules_json`，未对 `baseScore`、`totalRounds`、`scoreCap`、`xingMode`、`payMode`、`aiThinkDelayMs`/布尔规则等字段做白名单清洗与边界夹紧，且未限制单用户创建亲友圈数量（游客可无限刷建茶楼）。
- **修复要求**：
  - 抽离或复用统一的房间规则清洗函数（与 `roomManager.ts` 保持同一套白名单与数值夹紧：`baseScore`、`totalRounds`、`scoreCap`、`xingMode`、`payMode`、`turnTimeoutSec`、`enableRedBlackHu`、`enableDaXiaoZiHu`、`enableTianDiHu`、`autoWinSpecialHand` 等，强制 `roomMode: 'CLUB'`、`clubId: id`），在 `createClub()` 写入前及读取 `default_rules_json` 解析时均执行清洗；
  - 限制单个用户处于 `status = 'active'` 且为 `owner_id` 的亲友圈数量上限为 **5 个**（超限时抛出 `new HttpError(400, 'CLUB_LIMIT_REACHED', '每位玩家最多可创建 5 个茶楼')`）。

---

## 三、[P2 安全与校验] Apache 友好反代 IP 顺序 + 身份证严格历法校验

### 3.1 `packages/server/src/utils/http.ts:116-127`
- **背景**：生产环境前置代理为 Apache（`mod_proxy` 将真实客户端 IP 追加到 `X-Forwarded-For` 最右侧，但默认不会剥离客户端伪造的 `X-Real-IP`）。
- **修复要求**：在已校验回环来源（`isLoopback`）的前提下，**优先取 `x-forwarded-for` 最右侧非空项**，仅当 `x-forwarded-for` 缺失或为空时再回退 `x-real-ip`，最后回退 `cleanRemote`；同步更新 `packages/server/src/server.test.ts` 中对应的反代 IP 优先级用例。

### 3.2 `packages/server/src/services/authService.ts:108-135`
- **背景**：`parseChineseIdCard` 仅校验 `month 1..12`、`day 1..31`，放行 `20000231`（2 月 31 日）、`20010229`（非闰年 2 月 29 日）等不存在的历法日期。
- **修复要求**：用 `const d = new Date(Date.UTC(year, month - 1, day));` 执行严格往返校验（`d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day`），且不允许出生日期晚于当前北京日期；不合法日期返回 `{ valid: false, birthYear: 0, age: 0 }`。

---

## 四、[P1 UI 缺陷 · 一次修复 4 个联机弹窗] `ModalShell` 突出关窗圆钮 `✕` 安全净空

- **定位**：`packages/client/src/components/ModalShell.tsx:208-282`。
- **根因**：Phase-3 联机实测发现 `36x36px` 红色 `✕` 圆钮位于 `top: -10/-11`，向下侵入弹窗顶部约 `26px`，导致：
  1. 无 `subtitle` 的联机弹窗右上角交互控件被 `✕` 直接压住：`TeahouseModal`（`320x568`/`390x844` 压 `建茶楼`，`667x375` 擦 `申请加入`）、`OnlineLeaderboard`（`320x568` 压 `刷新`）、`JoinRoomModal`（`320x568` 压第 6 位房号格）；
  2. 有长 `subtitle` 的弹窗（`RealNameModal` `320x568`）副标题右端被 `✕` 遮挡。
- **修复要求**：
  - 在 `ModalShell.tsx` 中：
    1. 为 `subtitle` 容器增加左右安全内边距（例如 `padding: isShort ? '0 28px 3px' : '0 28px 6px'` 或在 `!hideClose && isNarrowW` 时给足右侧避让），确保 `RealNameModal` 等长副标题完整换行显示、绝不与 `✕` 圆钮相交；
    2. 在 `[data-modal-scroll]` 容器上，当 `!subtitle && !hideClose` 时增加顶部安全内边距（例如 `paddingTop: isShort ? 22 : 26`，保证滚动内容首行顶部起点位于 `✕` 圆钮底边之下），使 `TeahouseModal`、`OnlineLeaderboard`、`JoinRoomModal` 等全部无副标题弹窗首行控件与 `✕` 保持 `0px` 重叠！
    3. 确保不影响已有带 `subtitle` 弹窗（如 `SettingsModal`、`RoundResultModal`）的紧凑高度与五视口零溢出。

---

## 五、服务端回归单测补全（`packages/server/src/server.test.ts`）

补充确定性单测覆盖本轮全部后端改动：
1. **中国时区 `UTC+8` 跨日与未成年人窗口测试**：
   - 验证 `2026-12-20T15:59:59Z`（北京时间 `23:59:59`）为 `2026-12-20`，`2026-12-20T16:00:00Z`（北京时间次日 `00:00:00`）切换为 `2026-12-21`；
   - 验证未成年人在周五 `12:30 UTC`（北京时间周五 `20:30`）`canPlayNow === true`，而在周五 `20:30 UTC`（北京时间周六 `04:30`）`canPlayNow === false`。
2. **亲友圈规则清洗与建圈上限测试**：
   - 传入非法/越界 `defaultConfig`（如 `baseScore: -999`, `totalRounds: 999`, `roomMode: 'GOLD'`）建圈后，读取到的 `defaultConfig` 已严格夹紧清洗且 `roomMode === 'CLUB'`；
   - 同一用户连续创建 5 个茶楼成功，第 6 个返回 `400 CLUB_LIMIT_REACHED`。
3. **Apache 友好 `getClientIp` 顺序 + 身份证历法单测**：
   - 当回环请求同时携带伪造 `X-Real-IP: 9.9.9.9` 与 `X-Forwarded-For: 1.1.1.1, 203.0.113.55` 时，取最右侧 `X-Forwarded-For`（`203.0.113.55`）；无 `X-Forwarded-For` 时回退 `X-Real-IP`；
   - 实名认证接口拒绝 `110101200002311234`（2 月 31 日）与 `110101200102291234`（非闰年 2 月 29 日），接受合法闰年 `110101200002291234`。

---

## 六、发布同步与冻结后完整 QA 验收（严格按 `AGENTS.md`）

1. **版本同步与 APK 构建（在冻结前完成）**：
   - 将版本统一升至 **`v2.11.42 / Build 62`**：
     - `packages/client/android/app/build.gradle`（`versionName "2.11.42"`, `versionCode 62`）
     - `packages/client/src/services/updater.ts`（fallback `'2.11.42'` / `62`）
   - 运行 `./scripts/build-apk.sh --version 2.11.42 --version-code 62 --notes 'Phase-3 Round 2 时区、茶楼安全与联机弹窗精修' --notes '统一北京时间 00:00 刷新与未成年人合规窗口' --notes '修复 4 个联机弹窗关窗按钮遮挡及茶楼配置清洗与上限'`，确认 `releases/youxian-penghu.apk` 与 `/var/www/youxian-penghu-apk/youxian-penghu.apk`、`releases/SHA256SUMS.txt`、`releases/latest.json`、`releases/index.html` 版本和 SHA-256 完全一致。
2. **源码、元数据与 APK 全部冻结后，由独立测试代理运行完整 QA**：
   - `npm run typecheck`（exit 0）
   - `npm test`（shared + server + client 全部通过，含本轮新增全部单测）
   - `npm run build`（exit 0）
   - `npm run qa:games`（**单机 900/900 + 四人联机 900/900 + Gold 12/12 + 重连 3/3**，exit 0）
   - 持久化证据目录：`qa-baseline-20261220/final-qa/phase3-round2-build62-<UTC>/`（含 `QA-REPORT.md`、`STARTED_AT_UTC.txt`、`COMPLETED_AT_UTC.txt`、`LATEST_FINAL_FILE.txt`、`summary.json` 及 `offline/`、`online/`、`gold/`、`reconnect/`，且完成时间严格晚于全部源码与 APK 修改时间）。
3. **独立资深 UI 工程师五视口 + 联机弹窗实测**（`1440x900`, `1280x720`, `390x844`, `320x568`, `667x375`）：
   - 确认 0 `pageerror`、0 `console.error`、0 横纵向溢出、0 碰撞回归；
   - **必检 4 个联机弹窗与刷新文案**：在 `320x568` 与 `667x375` 实测 `TeahouseModal`、`OnlineLeaderboard`、`JoinRoomModal`、`RealNameModal` 的 `ModalShell` `✕` 圆钮与首行控件/副标题重叠像素均为 `0`，且 `SignInModal` / `ReliefModal` 显示 `北京时间 00:00 刷新`。
4. **最终提交**：
   - 核对 `git status` 干净，提交并推送至 `origin/main`。
