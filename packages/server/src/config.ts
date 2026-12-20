import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_RELEASES_DIR = path.resolve(__dirname, '../../../releases');

export const TEST_MAX_GOLD = 999_999_999;
export const TEST_MAX_YUANBAO = 9_999_999;

export interface ServerConfig {
  nodeEnv: string;
  host: string;
  port: number;
  dbPath: string;
  releasesDir: string;
  jwtSecret: string;
  jwtRefreshSecret: string;
  jwtAccessTtlSec: number;
  jwtRefreshTtlSec: number;
  adminApiKey: string;
  adminUsername: string;
  adminPassword: string;
  corsOrigin: string;
  sandboxPayment: boolean;
  testMaxAssets: boolean;
  antiAddictionStrict: boolean;
  turnTimeoutMs: number;
  roundEndAutoNextMs: number;
  aiActionDelayMs: number;
  matchmakingAiFillMs: number;
  dissolveTimeoutMs: number;
  waitingRoomIdleTtlMs: number;
  wsHeartbeatIntervalMs: number;
  wsHeartbeatTimeoutMs: number;
  httpRateLimitPerMin: number;
  wsRateLimitPerSec: number;
  chatQuickCooldownMs: number;
  chatTextCooldownMs: number;
  chatVoiceCooldownMs: number;
  chatPropCooldownMs: number;
  wechatAppId: string;
  wechatAppSecret: string;
  wechatMchId: string;
  wechatApiV3Key: string;
  alipayAppId: string;
  alipayPublicKey: string;
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function envBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return raw === '1' || raw.toLowerCase() === 'true';
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const config: ServerConfig = {
    nodeEnv,
    host: process.env.HOST ?? '0.0.0.0',
    port: envInt('PORT', 3100),
    dbPath: process.env.DB_PATH ?? './data/youxian-penghu.sqlite',
    releasesDir: process.env.RELEASES_DIR
      ? path.resolve(process.env.RELEASES_DIR)
      : DEFAULT_RELEASES_DIR,
    jwtSecret: process.env.JWT_SECRET ?? 'youxian-penghu-dev-jwt-secret-change-in-prod',
    jwtRefreshSecret:
      process.env.JWT_REFRESH_SECRET ?? 'youxian-penghu-dev-refresh-secret-change-in-prod',
    jwtAccessTtlSec: envInt('JWT_ACCESS_TTL_SEC', 7200),
    jwtRefreshTtlSec: envInt('JWT_REFRESH_TTL_SEC', 86400 * 14),
    adminApiKey: process.env.ADMIN_API_KEY ?? 'youxian-admin-dev-key-change-in-prod',
    adminUsername: (process.env.ADMIN_USERNAME ?? '').trim(),
    adminPassword: process.env.ADMIN_PASSWORD ?? '',
    corsOrigin: process.env.CORS_ORIGIN ?? '*',
    sandboxPayment: envBool('SANDBOX_PAYMENT', nodeEnv !== 'production'),
    testMaxAssets: envBool('TEST_MAX_ASSETS', nodeEnv !== 'production'),
    antiAddictionStrict: envBool('ANTI_ADDICTION_STRICT', false),
    turnTimeoutMs: envInt('TURN_TIMEOUT_MS', 20000),
    roundEndAutoNextMs: envInt('ROUND_END_AUTO_NEXT_MS', 15000),
    aiActionDelayMs: envInt('AI_ACTION_DELAY_MS', 2000),
    matchmakingAiFillMs: envInt('MATCHMAKING_AI_FILL_MS', 6000),
    dissolveTimeoutMs: envInt('DISSOLVE_TIMEOUT_MS', 30000),
    waitingRoomIdleTtlMs: envInt('WAITING_ROOM_IDLE_TTL_MS', 30 * 60 * 1000),
    wsHeartbeatIntervalMs: envInt('WS_HEARTBEAT_INTERVAL_MS', 15000),
    wsHeartbeatTimeoutMs: envInt('WS_HEARTBEAT_TIMEOUT_MS', 45000),
    httpRateLimitPerMin: envInt('HTTP_RATE_LIMIT_PER_MIN', 180),
    wsRateLimitPerSec: envInt('WS_RATE_LIMIT_PER_SEC', 20),
    chatQuickCooldownMs: envInt('CHAT_QUICK_COOLDOWN_MS', 800),
    chatTextCooldownMs: envInt('CHAT_TEXT_COOLDOWN_MS', 1000),
    chatVoiceCooldownMs: envInt('CHAT_VOICE_COOLDOWN_MS', 1500),
    chatPropCooldownMs: envInt('CHAT_PROP_COOLDOWN_MS', 1000),
    wechatAppId: process.env.WECHAT_APP_ID ?? '',
    wechatAppSecret: process.env.WECHAT_APP_SECRET ?? '',
    wechatMchId: process.env.WECHAT_MCH_ID ?? '',
    wechatApiV3Key: process.env.WECHAT_API_V3_KEY ?? 'sandbox-wechat-key',
    alipayAppId: process.env.ALIPAY_APP_ID ?? '',
    alipayPublicKey: process.env.ALIPAY_PUBLIC_KEY ?? 'sandbox-alipay-key',
    ...overrides,
  };
  if (config.nodeEnv === 'production') {
    config.sandboxPayment = false;
    config.testMaxAssets = false;
    // Capacitor Android 的 WebView 来源。浏览器同源访问无需跨域许可。
    if (!config.corsOrigin.trim() || config.corsOrigin.trim() === '*') config.corsOrigin = 'https://localhost';
  }
  return config;
}
