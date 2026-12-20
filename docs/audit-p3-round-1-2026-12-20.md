# 攸县碰胡 Phase-3 Round 1/6 深度精修任务单（2026-12-20）

- **基线提交**：`42e9d07`（Phase-2 终版，v2.11.40 / Build 60，线上已全量上线）
- **目标版本**：`v2.11.41 / Build 61`
- **本轮主线**：服务端安全与隐私边界加固（修复 `X-Forwarded-For` 首项伪造绕过限流、玩家登录防爆破锁定、亲友圈私密房信息越权读取、生产环境 500 内部报错脱敏）
- **协作分工**：严格遵守仓库 `AGENTS.md`——主工程师负责修复、构建与集成；指派独立资深 UI 工程师做五视口常规回归核验；指派独立测试工程师在**源码、发布元数据与 APK 全部冻结之后**执行 `npm run typecheck`、`npm test`、`npm run build`、`npm run qa:games`（单机 900 + 四人联机 900 + Gold 12 + 重连 3），并将 `summary.json` 及逐局目录持久化留存于 `qa-baseline-20261220/final-qa/`。

---

## 一、[P1 安全] 修复 `X-Forwarded-For` 左侧伪造绕过全站 HTTP 与管理登录限流

- **定位**：`packages/server/src/utils/http.ts:95-101`（被 `packages/server/src/routes/apiRouter.ts:84-115, 312` 调用；参考 `deploy/nginx.conf:18-46`）。
- **根因**：`getClientIp(req)` 无条件取 `forwarded.split(',')[0].trim()`。由于 Nginx（`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for`）与 Apache 均将真实客户端 IP **追加到最右侧**，攻击者只需在请求头伪造随机 `X-Forwarded-For: <random>`，即可完全绕过 `180/min` 全站 HTTP 限流（`apiRouter.ts:312`）与 `/api/admin/login` 8 次失败 15 分钟锁定（`apiRouter.ts:84-103`），同时用随机键撑爆内存中的限流映射表。
- **修复要求**：
  - 在 `packages/server/src/utils/http.ts` 的 `getClientIp(req)` 中：
    1. 读取 `const remote = req.socket.remoteAddress ?? '127.0.0.1';`，仅当 `remote` 为本机回环地址（`127.0.0.1`、`::1`、`::ffff:127.0.0.1`）时才信任反向代理头；直连非回环来源一律忽略 `x-real-ip` / `x-forwarded-for`，直接返回 `remote`；
    2. 处于受信任本地反代后方时，优先采用权威的 `x-real-ip`（若存在且非空，支持 string 或 string[] 末项）；否则解析 `x-forwarded-for` 逗号分隔列表，取**最右侧**非空项（绝不取 `[0]`）；
    3. 对返回的 IP 做 `trim()` 与长度截断（`<= 64` 字符，且剔除空白/控制字符），无有效值时兜底返回 `remote || 'unknown'`。
  - 同时检查 `packages/server/src/game/wsServer.ts` 中若存在基于 `req.socket.remoteAddress` / `getClientIp` 的限流键，确认无同类 `X-Forwarded-For[0]` 信任漏洞。

---

## 二、[P1 安全] 为玩家密码登录 `POST /api/auth/login` 补齐防爆破锁定

- **定位**：`packages/server/src/routes/apiRouter.ts:75-115, 338-346`。
- **根因**：`/api/admin/login` 已有 8 次/15 分钟防爆破锁定，但玩家密码登录 `POST /api/auth/login` 仅共享 `180 req/min` 全局 IP 限流（单 IP 每小时可尝试 10,800 次密码猜测）。
- **修复要求**：
  - 复用或抽象与 `adminLoginFailures` 同级别的安全防爆破窗口逻辑（带 15 分钟滑动窗口与有界 Map 清理上限，避免内存无限增长）：
    - 在 `POST /api/auth/login` 执行 `ctx.auth.loginWithPassword(...)` 之前，按 `pair:${clientIp}:${normalizedUsername}` 与 `user:${normalizedUsername}` 检查失败次数（例如 15 分钟内连续失败 `>= 10` 次即拒绝，返回 HTTP `429`，`code: 'LOGIN_RATE_LIMITED'`，中文提示如 `'登录失败次数过多，请 15 分钟后再试'`）；
    - 当 `loginWithPassword` 抛出认证失败（401 / `INVALID_CREDENTIALS`）时记录一次失败；
    - 当密码登录成功时，清理该 `(clientIp, normalizedUsername)` 与 `normalizedUsername` 的失败计数；
    - 注意不影响 `guestLogin`、`register`、`refresh` 或正常测试登录节奏。

---

## 三、[P1 隐私] 封堵 `GET /api/rooms/:roomCode` 亲友圈私密房越权查询

- **定位**：`packages/server/src/routes/apiRouter.ts:31, 828-837` 与 `packages/server/src/game/roomManager.ts:534-552`。
- **根因**：`joinRoom()`（`roomManager.ts:550-552`）对亲友圈房间严格校验 `this.clubs.assertApprovedMember(room.config.clubId, user.id)`，但 `GET /api/rooms/:roomCode` 仅调用 `requireAuth(req)` 就把完整 `RoomSnapshot`（入座玩家昵称/ID、规则、房间状态）直接暴露给了非本圈用户。
- **修复要求**：
  - 将 `RoomManager.getRoomInfo(roomCode: string, viewerUserId?: string)` 与 `apiRouter.ts:31` 接口升级为接收调用方 `user.id`；
  - 在 `apiRouter.ts:828-837` 将 `const user = requireAuth(req);` 的 `user.id` 传入 `ctx.rooms.getRoomInfo(roomInfoMatch.params.roomCode, user.id)`；
  - 在 `roomManager.ts:getRoomInfo` 中，若 `room.config.clubId` 非空且提供了 `viewerUserId`（或强制校验），调用 `this.clubs.assertApprovedMember(room.config.clubId, viewerUserId)`；非已审批亲友圈成员返回 `403`（`NOT_CLUB_MEMBER`），已审批成员正常返回 `200` 与 `RoomSnapshot`；普通非亲友圈房间行为保持不变。

---

## 四、[P2 加固] 生产环境 500 内部异常信息脱敏

- **定位**：`packages/server/src/routes/apiRouter.ts:1130-1146`。
- **根因**：捕获到非 `HttpError` 的未预期异常时，直接把 `err.message`（可能包含 SQLite 表名、约束名、文件路径等内部实现细节）返回给客户端。
- **修复要求**：
  - 保留所有显式 `HttpError` 的状态码、错误码与业务提示不变；
  - 对未预期的非 `HttpError` 异常：在服务端控制台记录错误日志（含方法、路径与异常摘要），当 `ctx.config.nodeEnv === 'production'` 时对外仅返回 `{ ok: false, code: 'INTERNAL_ERROR', message: '服务器内部错误，请稍后重试' }`，非生产环境仍可保留详细 `err.message` 便于本地调试。

---

## 五、服务端回归单测补全（`packages/server/src/server.test.ts`）

补充确定性单测覆盖上述全部 4 项修复：
1. **`getClientIp` 与 `X-Forwarded-For` 防伪造测试**：
   - 构造伪造左端 `X-Forwarded-For: 1.2.3.4, 203.0.113.9`（回环来源）验证取最右侧 `203.0.113.9` 而非 `1.2.3.4`，且变换左端伪造 IP 无法绕过 HTTP 限流或管理登录锁定；
   - 验证 `x-real-ip` 优先级高于 `x-forwarded-for`；
   - 验证非回环 `remoteAddress`（如 `198.51.100.7`）彻底忽略 `x-real-ip` 与 `x-forwarded-for`。
2. **玩家 `POST /api/auth/login` 防爆破锁定测试**：
   - 连续错误密码达到阈值后返回 `429` + `LOGIN_RATE_LIMITED`；
   - 正常登录（未达阈值前）成功后清除失败计数。
3. **亲友圈私密房 `GET /api/rooms/:roomCode` 隐私门禁测试**：
   - 非亲友圈成员请求亲友圈牌桌 `GET /api/rooms/:roomCode` 返回 `403`（`NOT_CLUB_MEMBER`）；
   - 已审批亲友圈成员请求同一房号返回 `200` 且返回房间信息。
4. **生产模式 500 脱敏测试**：
   - 在 `nodeEnv: 'production'` 下触发非 `HttpError` 内部异常时，响应为 `500`、`code: 'INTERNAL_ERROR'` 且不包含原始 SQLite/内部错误文本（非生产模式仍可返回细节）。

---

## 六、发布同步与冻结后完整 QA 验收（严格按 `AGENTS.md`）

1. **版本同步与 APK 构建（在冻结前完成）**：
   - 将版本统一升至 **`v2.11.41 / Build 61`**：
     - `packages/client/android/app/build.gradle`（`versionName "2.11.41"`, `versionCode 61`）
     - `packages/client/src/services/updater.ts`（fallback `'2.11.41'` / `61`）
   - 运行 `./scripts/build-apk.sh --version 2.11.41 --version-code 61 --notes 'Phase-3 Round 1 服务端安全与隐私加固' --notes '修复反代 IP 限流伪造与玩家密码登录防爆破锁定' --notes '亲友圈私密房查询权限校验与生产 500 错误脱敏'`，确保 `releases/youxian-penghu.apk` 与 `/var/www/youxian-penghu-apk/youxian-penghu.apk`、`releases/SHA256SUMS.txt`、`releases/latest.json`、`releases/index.html` 版本和 SHA-256 完全一致。
2. **源码、元数据与 APK 全部冻结后，由独立测试代理运行完整 QA**：
   - `npm run typecheck`（exit 0）
   - `npm test`（shared + server + client 全部通过，含本轮新增的全部服务端安全单测）
   - `npm run build`（exit 0）
   - `npm run qa:games`（**单机 900/900 + 四人联机 900/900 + Gold 12/12 + 重连 3/3**，exit 0）
   - 持久化证据目录：`qa-baseline-20261220/final-qa/phase3-round1-build61-<UTC>/`（含 `QA-REPORT.md`、`STARTED_AT_UTC.txt`、`COMPLETED_AT_UTC.txt`、`LATEST_FINAL_FILE.txt`、`summary.json` 及 `offline/`、`online/`、`gold/`、`reconnect/`，且完成时间严格晚于全部源码与 APK 修改时间）。
3. **独立资深 UI 工程师五视口回归核验**（`1440x900`, `1280x720`, `390x844`, `320x568`, `667x375`）：
   - 确认 0 `pageerror`、0 `console.error`、0 横纵向溢出、0 碰撞回归。
4. **最终提交**：
   - 核对 `git status` 干净，提交并推送至 `origin/main`。
