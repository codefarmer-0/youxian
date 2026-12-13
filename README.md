# 正宗湖南攸县碰胡（商用级全栈联机手游）

正宗湖南株洲攸县地方字牌「攸县碰胡（四人碰胡子）」全栈联机工程，包含确定性规则引擎、权威防作弊游戏服务端、商业化经济与合规系统、H5/移动端横屏牌桌客户端及 Docker 生产部署配置。

- 详细地方规则考证与计分规范请见：[docs/RULES.md](./docs/RULES.md)

---

## 目录结构

```text
youxian-penghu/
├── package.json                 # npm workspaces 根配置
├── tsconfig.base.json           # TypeScript 共享编译配置
├── docs/
│   └── RULES.md                 # 正宗湖南攸县碰胡规则与计分规范
├── packages/
│   ├── shared/                  # @youxian/shared：核心状态机引擎、脱敏视图、智能 AI、协议与 DTO
│   ├── server/                  # @youxian/server：权威 HTTP API + WebSocket 服务端 + SQLite 持久化 + APK 分发
│   └── client/                  # @youxian/client：移动端横屏优先 React + Vite + Capacitor 牌桌客户端
├── scripts/
│   └── build-apk.sh             # Android Release APK 一键签名打包脚本
├── releases/                    # 打包产物目录（youxian-penghu.apk 与 latest.json）
└── deploy/
    ├── Dockerfile               # 多阶段生产镜像（server + nginx web client）
    ├── docker-compose.yml       # 一键编排服务端与前端反代
    ├── nginx.conf               # SPA 静态托管 + /api & /ws & /download 反向代理
    └── .env.example             # 商用环境变量模板
```

---

## 快速启动（本地开发）

### 环境要求
- Node.js `>= 22.13`（推荐 Node.js `24.x`，内置 `node:sqlite`，零原生 C++ 编译依赖）
- npm `>= 10`

### 安装与构建
```bash
cd youxian-penghu
npm install
npm run build
```

### 运行测试与类型检查
```bash
npm run typecheck
npm test
npm run qa:games
```

每轮修改完成后，测试工程师用 `npm run qa:games` 分别完成 900 局单机和 900 局本机四人联机对局。UI 工程师负责检查和改进实际界面，覆盖横屏、竖屏及触控操作。合入修复后重新跑两组对局，发布前核对逐局记录和结算。

### 启动服务端与客户端
```bash
# 终端 1：启动权威游戏服务端（默认端口 3100，HTTP + WS /ws）
npm run dev:server

# 终端 2：启动前端开发服务器
npm run dev:client
```

### 内置开发测试账号
开发环境初始化 SQLite 数据库时会写入以下测试账号。生产环境停用内置测试账号。

| 角色 | 用户名 | 密码 | 初始资产 | 实名状态 |
| --- | --- | --- | --- | --- |
| 普通玩家 | `demo` | `Demo123456` | 50,000 金币 / 100 房卡 | 已实名（成年） |
| 运营管理员 | `admin` | `Admin123456` | 100,000 金币 / 500 房卡 | 已实名（成年） |

同时支持「游客一键登录」、「账号密码注册」、「手机验证码登录（开发模式万能码 `123456`）」与「微信授权登录适配器」。

---

## 服务端核心能力与 API 一览

默认监听 `http://0.0.0.0:3100`，WebSocket 入口 `ws://<host>:3100/ws`。
所有 REST 接口统一返回 `ApiResponse<T>`：`{ "ok": true, "data": ... }` 或 `{ "ok": false, "code": "...", "message": "..." }`。

### 1. 认证与版号合规（防沉迷）
- `POST /api/auth/guest` — 游客一键登录
- `POST /api/auth/register` — 账号密码注册
- `POST /api/auth/login` — 账号密码登录
- `POST /api/auth/wechat` — 微信授权登录适配器
- `POST /api/auth/phone/code` / `POST /api/auth/phone` — 手机验证码登录适配器
- `POST /api/auth/refresh` / `POST /api/auth/logout` — Refresh Token 轮换与注销
- `GET /api/me` — 当前玩家档案与防沉迷状态
- `GET /api/compliance/status` / `POST /api/compliance/real-name` — 实名认证登记与未成年人时段/充值限额校验

### 2. 权威联机房间与匹配（WebSocket `/ws` + REST 辅助）
- `GET /api/matchmaking/tiers` — 金币场初中高级配置（底分、准入、台费）
- `POST /api/rooms` / `GET /api/rooms/:roomCode` — 创建/查询好友约局房（6 位房号）
- WebSocket 协议（见 `packages/shared/src/protocol.ts`）：
  - `AUTH`（支持首包认证或 `?token=` 握手鉴权）
  - `CREATE_ROOM` / `JOIN_ROOM` / `LEAVE_ROOM` / `READY` / `START_GAME`（支持智能 AI 补位）
  - `QUICK_MATCH` / `CANCEL_MATCH`（金币场快速匹配，超时自动补智能 AI 随时开局）
  - `GAME_ACTION`（吃/下比/碰/扫/跑/提/胡/过/出牌全权威校验）
  - `NEXT_ROUND` / `REQUEST_DISSOLVE` / `VOTE_DISSOLVE` / `TOGGLE_AUTO_PLAY`
  - `CHAT_QUICK` / `CHAT_EMOJI` / `PING` / `RECONNECT_SYNC`
- **防作弊与高可用保障**：
  - 所有下发状态强制经 `sanitizeStateForSeat(state, seat)` 脱敏，绝不泄露对手手牌、他人暗扫牌及底牌内容。
  - 支持断线重连恢复、回合倒计时自动托管（调用共享智能 AI）、心跳保活与单连接操作限流。

### 3. 商业化经济、商城与福利
- `GET /api/ledger` — 双货币（金币 / 房卡）幂等流水账本
- `GET /api/shop/products` — 商城礼包列表
- `POST /api/shop/orders` / `GET /api/shop/orders` — 创建订单与历史订单
- `POST /api/shop/orders/:orderNo/sandbox-pay` — 沙箱支付（仅 `SANDBOX_PAYMENT=true` 可用）
- `POST /api/shop/callback/:provider` — 开发环境的支付回调与幂等发货模拟接口（`X-Signature` HMAC-SHA256 验签）
- `GET /api/rewards/checkin` / `POST /api/rewards/checkin` — 每日连续 7 天签到
- `GET /api/rewards/tasks` / `POST /api/rewards/tasks/:taskId/claim` — 新手成长任务
- `GET /api/rewards/bankruptcy` / `POST /api/rewards/bankruptcy/claim` — 破产补助（金币低于 1000 时每日限领 3 次）

### 4. 亲友圈 / 茶楼、战绩回放与榜单
- `POST /api/clubs` / `GET /api/clubs` / `GET /api/clubs/by-code/:clubCode` / `GET /api/clubs/:clubId`
- `POST /api/clubs/:clubId/join` / `POST /api/clubs/:clubId/members/:userId/review` — 入会申请与馆主审批
- `POST /api/clubs/:clubId/tables` / `GET /api/clubs/:clubId/records` — 茶楼开桌与茶楼战绩
- `GET /api/records` / `GET /api/records/:matchId` / `GET /api/records/:matchId/replays/:roundIndex` / `GET /api/replays/:replayId` — 完整战绩与按步回放数据
- `GET /api/leaderboard?type=gold|wins|score` — 多维度排行榜
- `GET /api/announcements` — 跑马灯与活动公告

### 5. 运维监控与管理后台
- `GET /health` — 数据库连通性、在线连接数、活跃房间数健康检查
- 管理接口（需 `X-Admin-Key` 或管理员角色 JWT）：
  - `GET /api/admin/stats` — 实时在线、活跃牌桌、总注册、对局与付费营收统计
  - `POST /api/admin/announcements` / `DELETE /api/admin/announcements/:id` — 公告发布（同步 WS 全服推送）与下线
  - `POST /api/admin/users/:userId/ban` / `POST /api/admin/users/:userId/unban` — 风控封禁（立即踢下线并吊销 Refresh Token）
  - `GET /api/admin/audit-logs` — 后台操作审计日志

### 6. Android APK 打包与分发下载
服务端内置 APK 静态分发与湘派移动下载页（默认读取 `youxian-penghu/releases/`，可通过环境变量 `RELEASES_DIR` 指定）：
- `GET /download` — 移动端友好的湘派风格《湘韵·攸县碰胡》APK 下载引导页（展示版本、包体大小、SHA-256、安装步骤与单机/联机双模式介绍）
- `GET /download/latest.json` — 返回 `releases/latest.json` 元数据（`version`、`fileName`、`sizeBytes`、`sha256`、`builtAt`、`minSdk`、`targetSdk`、`packageId`、`downloadUrl`）；未构建时返回 404 友好提示
- `GET / HEAD /download/youxian-penghu.apk` — 流式下载签名 APK（附带 `Content-Type: application/vnd.android.package-archive`、`Content-Disposition`、`Content-Length` 与 `X-Content-SHA256`）

#### 一键打包 Android 签名 APK
```bash
cd youxian-penghu
bash scripts/build-apk.sh
```
构建完成后会在 `releases/` 目录生成：
- `releases/youxian-penghu.apk` — 已签名、可直接在 Android 真机安装的 Release 安装包（横屏锁定，内置零配置单机模式 + 可配置联机服务器地址）
- `releases/latest.json` — 发布元数据（版本号、文件大小、SHA-256 校验值、SDK 信息）

启动服务端后，手机浏览器访问 `http://<服务器IP>:3100/download`（或经 Nginx 访问 `http://<服务器IP>:8080/download`）即可直接下载安装。

#### 静态发布目录与公网 HTTPS 绑定
若通过本机 Apache 静态托管对外分发，可使用服务端内置脚本生成静态下载页：
```bash
node packages/server/dist/generateDownloadPage.js \
  /var/www/youxian-penghu-apk/index.html \
  releases/index.html
```
- 公网下载页：`https://fail2banclientaws4.petsanything.com/apk/`
- 公网 APK 直链：`https://fail2banclientaws4.petsanything.com/apk/youxian-penghu.apk`
- 公网元数据：`https://fail2banclientaws4.petsanything.com/apk/latest.json`

---

## Docker 生产部署指南

```bash
cd youxian-penghu/deploy
cp .env.example .env
# 编辑 .env，务必替换 JWT_SECRET、JWT_REFRESH_SECRET、ADMIN_API_KEY 及支付密钥

docker compose up -d --build
```

部署完成后：
- Web 客户端 + 反向代理：`http://<server-ip>:8080`
- 服务端健康检查：`http://<server-ip>:3100/health`
- SQLite 数据持久化于 Docker Volume `youxian_data`（`/app/data/youxian-penghu.sqlite`，开启 WAL 模式）

---

## 生产服务状态

`NODE_ENV=production` 强制关闭测试满资产、模拟支付、测试微信与短信登录及模拟实名登记。当前开放游客和账号登录。生产环境跨域来源缺省为 Android WebView 的 `https://localhost`。登录页可通过 `VITE_USER_AGREEMENT_URL` 和 `VITE_PRIVACY_POLICY_URL` 指向正式协议，缺省显示内置服务与隐私说明。

## 商用上线前检查清单（Production Go-Live Checklist）

1. **安全与密钥**
   - [ ] 替换 `JWT_SECRET`、`JWT_REFRESH_SECRET`、`ADMIN_API_KEY` 为 `>= 32` 字节高熵随机密钥，禁止提交 `.env` 至代码库。
   - [ ] 配置 `CORS_ORIGIN` 为正式业务域名，关闭通配符 `*`。
   - [ ] 在公网入口（Nginx / 云 LB）启用 TLS/HTTPS 与 WSS（`wss://`），并配置合理 WAF/DDoS 防护。
   - [ ] 删除或修改内置 `demo` / `admin` 开发测试账号密码。
2. **支付与账本安全**
   - [ ] 设置 `SANDBOX_PAYMENT=false` 彻底关闭沙箱支付入口。
   - [ ] 接入正式微信支付 V3 / 支付宝公钥证书验签，并核对回调金额、商户号与幂等流水表。
3. **版号与防沉迷合规**
   - [ ] 设置 `ANTI_ADDICTION_STRICT=true`，接入国家新闻出版署网络游戏防沉迷实名认证系统接口。
   - [ ] 在客户端登录页与大厅展示版号信息、适龄提示（12+/16+）、健康游戏忠告与用户隐私协议。
4. **数据备份与监控**
   - [ ] 配置 SQLite 在线热备（`sqlite3 .backup` 定时任务上传至对象存储）或高并发场景平滑迁移至 PostgreSQL。
   - [ ] 接入 `/health` 探活与 `/api/admin/stats` 指标告警（内存、房间堆积、错误率）。
