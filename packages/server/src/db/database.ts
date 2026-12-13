import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { TEST_MAX_GOLD, TEST_MAX_YUANBAO } from '../config.js';
import { hashPassword } from '../utils/crypto.js';

export interface UserRow {
  id: string;
  username: string | null;
  password_hash: string | null;
  password_salt: string | null;
  nickname: string;
  avatar: string;
  login_type: string;
  openid: string | null;
  phone: string | null;
  gold: number;
  diamonds: number;
  role: string;
  banned_until: number;
  ban_reason: string | null;
  real_name_verified: number;
  real_name_masked: string | null;
  id_card_hash: string | null;
  is_minor: number;
  age_group: string;
  daily_play_minutes: number;
  last_play_date: string | null;
  total_games: number;
  total_wins: number;
  total_score: number;
  created_at: number;
  updated_at: number;
}

export class AppDatabase {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;
  private readonly testMaxAssets: boolean;
  private txDepth = 0;

  constructor(dbPath: string, options: { testMaxAssets?: boolean; seedTestUsers?: boolean } = {}) {
    this.dbPath = dbPath;
    this.testMaxAssets = Boolean(options.testMaxAssets);
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA synchronous = NORMAL;');
    }
    this.migrate();
    this.seedDefaults(options.seedTestUsers ?? true);
  }

  public transaction<T>(fn: () => T): T {
    const isOuter = this.txDepth === 0;
    const sp = `sp_${this.txDepth}`;
    if (isOuter) {
      this.db.exec('BEGIN IMMEDIATE');
    } else {
      this.db.exec(`SAVEPOINT ${sp}`);
    }
    this.txDepth += 1;
    try {
      const result = fn();
      this.txDepth -= 1;
      if (isOuter) {
        this.db.exec('COMMIT');
      } else {
        this.db.exec(`RELEASE SAVEPOINT ${sp}`);
      }
      return result;
    } catch (err) {
      this.txDepth -= 1;
      try {
        if (isOuter) {
          this.db.exec('ROLLBACK');
        } else {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
          this.db.exec(`RELEASE SAVEPOINT ${sp}`);
        }
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  public healthCheck(): boolean {
    const row = this.db.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
    return row?.ok === 1;
  }

  public close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE,
        password_hash TEXT,
        password_salt TEXT,
        nickname TEXT NOT NULL,
        avatar TEXT NOT NULL DEFAULT 'portrait-player',
        login_type TEXT NOT NULL DEFAULT 'guest',
        openid TEXT UNIQUE,
        phone TEXT UNIQUE,
        gold INTEGER NOT NULL DEFAULT 10000,
        diamonds INTEGER NOT NULL DEFAULT 20,
        role TEXT NOT NULL DEFAULT 'player',
        banned_until INTEGER NOT NULL DEFAULT 0,
        ban_reason TEXT,
        real_name_verified INTEGER NOT NULL DEFAULT 0,
        real_name_masked TEXT,
        id_card_hash TEXT,
        is_minor INTEGER NOT NULL DEFAULT 0,
        age_group TEXT NOT NULL DEFAULT 'unverified',
        daily_play_minutes INTEGER NOT NULL DEFAULT 0,
        last_play_date TEXT,
        total_games INTEGER NOT NULL DEFAULT 0,
        total_wins INTEGER NOT NULL DEFAULT 0,
        total_score INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_rank_gold ON users(gold DESC, total_wins DESC, id, banned_until)
        WHERE role != 'admin';
      CREATE INDEX IF NOT EXISTS idx_rank_wins ON users(total_wins DESC, total_score DESC, id, banned_until)
        WHERE role != 'admin' AND total_games > 0;
      CREATE INDEX IF NOT EXISTS idx_rank_score ON users(total_score DESC, total_wins DESC, id, banned_until)
        WHERE role != 'admin' AND total_games > 0;

      CREATE TABLE IF NOT EXISTS refresh_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS ledger_entries (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        currency TEXT NOT NULL CHECK (currency IN ('gold', 'diamonds')),
        delta INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        reason TEXT NOT NULL,
        ref_id TEXT,
        meta_json TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_ledger_user_created ON ledger_entries(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS shop_products (
        id TEXT PRIMARY KEY,
        sku TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('gold', 'diamonds', 'bundle')),
        price_cents INTEGER NOT NULL,
        reward_gold INTEGER NOT NULL DEFAULT 0,
        reward_diamonds INTEGER NOT NULL DEFAULT 0,
        bonus_text TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS payment_orders (
        id TEXT PRIMARY KEY,
        order_no TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        provider TEXT NOT NULL CHECK (provider IN ('wechat', 'alipay', 'sandbox')),
        amount_cents INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
        idempotency_key TEXT,
        provider_trade_no TEXT,
        callback_idempotency_key TEXT UNIQUE,
        paid_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES shop_products(id)
      );
      CREATE INDEX IF NOT EXISTS idx_orders_user ON payment_orders(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS daily_checkins (
        user_id TEXT NOT NULL,
        checkin_date TEXT NOT NULL,
        streak_day INTEGER NOT NULL,
        reward_gold INTEGER NOT NULL DEFAULT 0,
        reward_diamonds INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, checkin_date),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS user_tasks (
        user_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0,
        target INTEGER NOT NULL DEFAULT 1,
        claimed INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, task_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS bankruptcy_claims (
        user_id TEXT NOT NULL,
        claim_date TEXT NOT NULL,
        claim_count INTEGER NOT NULL DEFAULT 0,
        total_gold INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, claim_date),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS clubs (
        id TEXT PRIMARY KEY,
        club_code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        notice TEXT NOT NULL DEFAULT '',
        default_rules_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at INTEGER NOT NULL,
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS club_members (
        club_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
        status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (club_id, user_id),
        FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_club_members_user ON club_members(user_id, status);
      CREATE INDEX IF NOT EXISTS idx_club_members_status ON club_members(club_id, status, joined_at);

      CREATE TABLE IF NOT EXISTS club_tables (
        id TEXT PRIMARY KEY,
        club_id TEXT NOT NULL,
        room_code TEXT NOT NULL,
        rules_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_club_tables_club ON club_tables(club_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS match_records (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        mode TEXT NOT NULL,
        club_id TEXT,
        round_count INTEGER NOT NULL,
        rules_json TEXT NOT NULL,
        players_json TEXT NOT NULL,
        scores_json TEXT NOT NULL,
        winner_ids_json TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        finished_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_match_records_finished ON match_records(finished_at DESC);
      CREATE INDEX IF NOT EXISTS idx_match_records_club ON match_records(club_id, finished_at DESC);

      CREATE TABLE IF NOT EXISTS match_participants (
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        seat INTEGER NOT NULL,
        final_score INTEGER NOT NULL,
        is_winner INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (match_id, user_id),
        FOREIGN KEY (match_id) REFERENCES match_records(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_match_participants_user ON match_participants(user_id, match_id);

      CREATE TABLE IF NOT EXISTS round_replays (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        round_index INTEGER NOT NULL,
        seed INTEGER NOT NULL,
        initial_state_json TEXT NOT NULL,
        actions_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (match_id, round_index),
        FOREIGN KEY (match_id) REFERENCES match_records(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS announcements (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        level TEXT NOT NULL DEFAULT 'info',
        active INTEGER NOT NULL DEFAULT 1,
        starts_at INTEGER NOT NULL,
        ends_at INTEGER NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        target_id TEXT,
        detail_json TEXT,
        created_at INTEGER NOT NULL
      );
    `);

    // Idempotent schema migrations for existing SQLite databases
    try {
      this.db.exec('ALTER TABLE payment_orders ADD COLUMN idempotency_key TEXT;');
    } catch {
      // Column already exists
    }
    this.db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_user_idem ON payment_orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;'
    );
  }

  private seedDefaults(seedTestUsers: boolean): void {
    const now = Date.now();

    const products = [
      {
        id: 'prod_gold_6',
        sku: 'GOLD_60000',
        name: '6万金币礼包',
        description: '新手畅玩初级/中级金币场首选',
        category: 'gold',
        price_cents: 600,
        reward_gold: 60000,
        reward_diamonds: 0,
        bonus_text: '首充双倍热销',
        sort_order: 1,
      },
      {
        id: 'prod_gold_30',
        sku: 'GOLD_350000',
        name: '35万金币礼包',
        description: '超值中高级场补给包，加赠5万金币',
        category: 'gold',
        price_cents: 3000,
        reward_gold: 350000,
        reward_diamonds: 0,
        bonus_text: '加赠16%',
        sort_order: 2,
      },
      {
        id: 'prod_dia_12',
        sku: 'DIAMOND_30',
        name: '30 枚鎏金元宝',
        description: '好友约局与茶楼开桌通用元宝',
        category: 'diamonds',
        price_cents: 1200,
        reward_gold: 0,
        reward_diamonds: 30,
        bonus_text: '约局必备',
        sort_order: 3,
      },
      {
        id: 'prod_dia_68',
        sku: 'DIAMOND_200',
        name: '200 枚馆主元宝箱',
        description: '亲友圈馆主特惠大包',
        category: 'diamonds',
        price_cents: 6800,
        reward_gold: 20000,
        reward_diamonds: 200,
        bonus_text: '馆主推荐',
        sort_order: 4,
      },
      {
        id: 'prod_bundle_18',
        sku: 'BUNDLE_STARTER',
        name: '攸县雀神启航包',
        description: '12万金币 + 25 枚元宝组合礼包',
        category: 'bundle',
        price_cents: 1800,
        reward_gold: 120000,
        reward_diamonds: 25,
        bonus_text: '超值组合',
        sort_order: 5,
      },
    ];

    const insertProd = this.db.prepare(`
      INSERT OR IGNORE INTO shop_products
      (id, sku, name, description, category, price_cents, reward_gold, reward_diamonds, bonus_text, enabled, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    for (const p of products) {
      insertProd.run(
        p.id,
        p.sku,
        p.name,
        p.description,
        p.category,
        p.price_cents,
        p.reward_gold,
        p.reward_diamonds,
        p.bonus_text,
        p.sort_order
      );
    }

    // Upgrade legacy room-card/diamond shop labels to unified Yuanbao copy
    const updateProdCopy = this.db.prepare(
      'UPDATE shop_products SET name = ?, description = ? WHERE id = ?'
    );
    updateProdCopy.run('30 枚鎏金元宝', '好友约局与茶楼开桌通用元宝', 'prod_dia_12');
    updateProdCopy.run('200 枚馆主元宝箱', '亲友圈馆主特惠大包', 'prod_dia_68');
    updateProdCopy.run('攸县雀神启航包', '12万金币 + 25 枚元宝组合礼包', 'prod_bundle_18');

    const annCount = this.db.prepare('SELECT COUNT(*) AS cnt FROM announcements').get() as {
      cnt: number;
    };
    if (annCount.cnt === 0) {
      this.db
        .prepare(
          `INSERT INTO announcements (id, title, content, level, active, starts_at, ends_at, created_by, created_at)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`
        )
        .run(
          'ann_welcome',
          '欢迎来到正宗湖南攸县碰胡',
          '地道攸县碰胡子：碰胡、扫胡、跑胡、提胡、五福连中、翻醒中庄！绿色竞技，文明娱乐，谨防沉迷。',
          'highlight',
          now - 60_000,
          now + 365 * 86400_000,
          'system',
          now
        );
    }

    if (!seedTestUsers) return;

    // Seed built-in QA / demo accounts if not present
    const demoPass = hashPassword('Demo123456');
    const adminPass = hashPassword('Admin123456');
    const demoGold = this.testMaxAssets ? TEST_MAX_GOLD : 50000;
    const demoCards = this.testMaxAssets ? TEST_MAX_YUANBAO : 100;
    const adminGold = this.testMaxAssets ? TEST_MAX_GOLD : 100000;
    const adminCards = this.testMaxAssets ? TEST_MAX_YUANBAO : 500;
    const insertUser = this.db.prepare(`
      INSERT OR IGNORE INTO users
      (id, username, password_hash, password_salt, nickname, avatar, login_type, gold, diamonds, role,
       real_name_verified, real_name_masked, age_group, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'password', ?, ?, ?, 1, ?, 'adult', ?, ?)
    `);
    insertUser.run(
      'user_demo_1',
      'demo',
      demoPass.hash,
      demoPass.salt,
      '攸县牌友小湘',
      'portrait-lady',
      demoGold,
      demoCards,
      'player',
      '张*湘',
      now,
      now
    );
    insertUser.run(
      'user_admin_1',
      'admin',
      adminPass.hash,
      adminPass.salt,
      '运营管理员',
      'portrait-scholar',
      adminGold,
      adminCards,
      'admin',
      '管*员',
      now,
      now
    );

    // Idempotent startup migration: assign distinct built-in portraits without touching real users or customized avatars
    this.db
      .prepare(
        `UPDATE users
         SET avatar = 'portrait-lady', updated_at = ?
         WHERE id = 'user_demo_1' AND avatar IN ('portrait-player', 'avatar_1', 'avatar_admin', 'default', '')`
      )
      .run(now);
    this.db
      .prepare(
        `UPDATE users
         SET avatar = 'portrait-scholar', updated_at = ?
         WHERE id = 'user_admin_1' AND avatar IN ('portrait-player', 'avatar_1', 'avatar_admin', 'default', '')`
      )
      .run(now);

    // In testMaxAssets mode, ensure existing built-in demo/admin accounts are boosted to max assets
    if (this.testMaxAssets) {
      this.db
        .prepare(
          `UPDATE users
           SET gold = MAX(gold, ?), diamonds = MAX(diamonds, ?), updated_at = ?
           WHERE username IN ('demo', 'admin')`
        )
        .run(TEST_MAX_GOLD, TEST_MAX_YUANBAO, now);
    }
  }
}
