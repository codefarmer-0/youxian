import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { loadConfig, type ServerConfig } from './config.js';
import { AppDatabase } from './db/database.js';
import { RoomManager } from './game/roomManager.js';
import { attachWebSocketServer } from './game/wsServer.js';
import { createApiHandler } from './routes/apiRouter.js';
import { AuthService } from './services/authService.js';
import { ClubService } from './services/clubService.js';
import { DownloadService } from './services/downloadService.js';
import { EconomyService } from './services/economyService.js';
import { OpsService } from './services/opsService.js';
import { SlidingWindowRateLimiter } from './utils/rateLimiter.js';

export interface YouxianServerApp {
  config: ServerConfig;
  db: AppDatabase;
  auth: AuthService;
  economy: EconomyService;
  clubs: ClubService;
  ops: OpsService;
  downloads: DownloadService;
  rooms: RoomManager;
  httpServer: http.Server;
  start(): Promise<{ host: string; port: number; baseUrl: string; wsUrl: string }>;
  stop(): Promise<void>;
}

export function createServerApp(overrides: Partial<ServerConfig> = {}): YouxianServerApp {
  const config = loadConfig(overrides);
  const db = new AppDatabase(config.dbPath, {
    testMaxAssets: config.testMaxAssets,
    seedTestUsers: config.nodeEnv !== 'production',
  });
  const auth = new AuthService(db, config);
  auth.ensureBootstrapAdmin();
  const economy = new EconomyService(db, config);
  const clubs = new ClubService(db, economy);
  const ops = new OpsService(db);
  const downloads = new DownloadService(config.releasesDir);
  const rooms = new RoomManager(config, auth, economy, clubs, ops, db);
  const rateLimiter = new SlidingWindowRateLimiter(config.httpRateLimitPerMin, 60_000);

  const apiHandler = createApiHandler({
    config,
    db,
    auth,
    economy,
    clubs,
    ops,
    downloads,
    rateLimiter,
    rooms,
  });

  const httpServer = http.createServer((req, res) => {
    void apiHandler(req, res);
  });

  const wsHandle = attachWebSocketServer({
    server: httpServer,
    config,
    auth,
    rooms,
  });

  const limiterGc = setInterval(() => rateLimiter.cleanup(), 60_000);

  return {
    config,
    db,
    auth,
    economy,
    clubs,
    ops,
    downloads,
    rooms,
    httpServer,
    async start() {
      await new Promise<void>((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(config.port, config.host, () => {
          httpServer.off('error', reject);
          resolve();
        });
      });
      const addr = httpServer.address() as AddressInfo;
      const host = addr.address === '0.0.0.0' || addr.address === '::' ? '127.0.0.1' : addr.address;
      const port = addr.port;
      return {
        host,
        port,
        baseUrl: `http://${host}:${port}`,
        wsUrl: `ws://${host}:${port}/ws`,
      };
    },
    async stop() {
      clearInterval(limiterGc);
      rooms.shutdown();
      await wsHandle.close();
      await new Promise<void>((resolve) => {
        if (!httpServer.listening) {
          resolve();
          return;
        }
        httpServer.close(() => resolve());
      });
      db.close();
    },
  };
}
