import type {
  BankruptcySubsidyStatus,
  CurrencyType,
  DailyCheckInStatus,
  LedgerEntry,
  OrderRecord,
  ShopItem,
  TaskItem,
} from '@youxian/shared';
import { TEST_MAX_GOLD, TEST_MAX_YUANBAO, type ServerConfig } from '../config.js';
import type { AppDatabase } from '../db/database.js';
import { hmacSha256Hex, randomDigits, randomId, timingSafeEqualStr } from '../utils/crypto.js';
import { HttpError, parsePositiveIntLimit } from '../utils/http.js';

export type PaymentProvider = 'wechat' | 'alipay' | 'sandbox';
type DbCurrency = 'gold' | 'diamonds';

export interface LedgerMutationResult extends LedgerEntry {
  idempotencyKey: string;
  deduplicated: boolean;
}

export interface OrderWithPayParams extends OrderRecord {
  orderNo: string;
  payParams?: Record<string, string>;
  deduplicated?: boolean;
}

export interface PaymentGatewayAdapter {
  readonly provider: PaymentProvider;
  createPayParams(order: OrderWithPayParams, item: ShopItem): Record<string, string>;
  verifyCallbackSignature(payload: Record<string, unknown>, signature: string): boolean;
}

interface NoviceTaskDef {
  id: string;
  title: string;
  description: string;
  target: number;
  rewardGold: number;
  rewardRoomCards: number;
}

export const NOVICE_TASKS: NoviceTaskDef[] = [
  {
    id: 'task_real_name',
    title: '完成实名认证',
    description: '完成防沉迷实名信息登记，领取合规礼包',
    target: 1,
    rewardGold: 5000,
    rewardRoomCards: 5,
  },
  {
    id: 'task_first_game',
    title: '完成首局对局',
    description: '在金币场或好友房完成 1 局正宗攸县碰胡',
    target: 1,
    rewardGold: 3000,
    rewardRoomCards: 3,
  },
  {
    id: 'task_first_win',
    title: '初尝胡牌滋味',
    description: '在联机对局中胡牌 1 次',
    target: 1,
    rewardGold: 6000,
    rewardRoomCards: 5,
  },
  {
    id: 'task_join_club',
    title: '加入亲友茶楼',
    description: '创建或加入任意亲友圈茶楼',
    target: 1,
    rewardGold: 4000,
    rewardRoomCards: 5,
  },
];

const CHECKIN_REWARDS: Array<{ gold: number; roomCards: number }> = [
  { gold: 2000, roomCards: 1 },
  { gold: 3000, roomCards: 1 },
  { gold: 4000, roomCards: 2 },
  { gold: 5000, roomCards: 2 },
  { gold: 6000, roomCards: 3 },
  { gold: 8000, roomCards: 3 },
  { gold: 15000, roomCards: 8 },
];

const BANKRUPTCY_THRESHOLD = 1000;
const BANKRUPTCY_DAILY_LIMIT = 3;
const BANKRUPTCY_GRANT_GOLD = 3000;

function canonicalSignPayload(payload: Record<string, unknown>): string {
  const keys = Object.keys(payload)
    .filter((k) => k !== 'signature' && payload[k] !== undefined && payload[k] !== null)
    .sort();
  return keys.map((k) => `${k}=${String(payload[k])}`).join('&');
}

function toDbCurrency(currency: CurrencyType | DbCurrency): DbCurrency {
  if (currency === 'ROOM_CARD' || currency === 'diamonds') return 'diamonds';
  return 'gold';
}

function toSharedCurrency(currency: DbCurrency): CurrencyType {
  return currency === 'diamonds' ? 'ROOM_CARD' : 'GOLD';
}

function toSharedCategory(cat: string): ShopItem['category'] {
  if (cat === 'diamonds' || cat === 'ROOM_CARD') return 'ROOM_CARD';
  if (cat === 'bundle' || cat === 'BUNDLE') return 'BUNDLE';
  return 'GOLD';
}

function toSharedChannel(provider: string): OrderRecord['channel'] {
  const up = provider.toUpperCase();
  if (up === 'WECHAT') return 'WECHAT';
  if (up === 'ALIPAY') return 'ALIPAY';
  return 'SANDBOX';
}

function toSharedOrderStatus(status: string): OrderRecord['status'] {
  const up = status.toUpperCase();
  if (up === 'PAID' || up === 'FAILED' || up === 'REFUNDED') return up;
  return 'PENDING';
}

class HmacPaymentAdapter implements PaymentGatewayAdapter {
  constructor(
    public readonly provider: PaymentProvider,
    private readonly secretKey: string
  ) {}

  createPayParams(order: OrderWithPayParams, item: ShopItem): Record<string, string> {
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = randomId('nc');
    const signInput = `orderNo=${order.orderNo}&amountCents=${order.priceCents}&itemId=${item.id}&ts=${ts}&nonce=${nonce}`;
    const signature = hmacSha256Hex(this.secretKey, signInput);
    return {
      provider: this.provider,
      orderNo: order.orderNo,
      amountCents: String(order.priceCents),
      timestamp: ts,
      nonce,
      signature,
      prepayId: `${this.provider}_prepay_${order.orderNo}`,
    };
  }

  verifyCallbackSignature(payload: Record<string, unknown>, signature: string): boolean {
    if (!signature) return false;
    const expected = hmacSha256Hex(this.secretKey, canonicalSignPayload(payload));
    return timingSafeEqualStr(signature, expected);
  }
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function yesterdayStr(): string {
  return new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
}

export class EconomyService {
  private readonly adapters: Record<PaymentProvider, PaymentGatewayAdapter>;

  constructor(
    private readonly db: AppDatabase,
    private readonly config: ServerConfig
  ) {
    this.adapters = {
      wechat: new HmacPaymentAdapter('wechat', config.wechatApiV3Key),
      alipay: new HmacPaymentAdapter('alipay', config.alipayPublicKey),
      sandbox: new HmacPaymentAdapter('sandbox', 'sandbox-payment-secret'),
    };
  }

  public getAdapter(provider: PaymentProvider): PaymentGatewayAdapter {
    return this.adapters[provider];
  }

  public normalizeProvider(raw?: string): PaymentProvider {
    const lower = (raw ?? 'sandbox').toLowerCase();
    if (lower === 'wechat' || lower === 'alipay' || lower === 'sandbox') {
      return lower;
    }
    throw new HttpError(400, 'INVALID_PROVIDER', 'Unsupported payment provider');
  }

  public applyLedgerChange(params: {
    userId: string;
    currency: CurrencyType | DbCurrency;
    delta: number;
    reason: string;
    idempotencyKey: string;
    refId?: string;
    meta?: Record<string, unknown>;
    allowNegativeFloor?: boolean;
  }): LedgerMutationResult {
    if (!params.idempotencyKey || params.idempotencyKey.trim().length < 3) {
      throw new HttpError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency key is required');
    }
    if (!Number.isInteger(params.delta)) {
      throw new HttpError(400, 'INVALID_DELTA', 'Currency delta must be an integer');
    }

    const dbCurrency = toDbCurrency(params.currency);

    return this.db.transaction(() => {
      const existing = this.db.db
        .prepare('SELECT * FROM ledger_entries WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as
        | {
            id: string;
            idempotency_key: string;
            user_id: string;
            currency: DbCurrency;
            delta: number;
            balance_after: number;
            reason: string;
            ref_id: string | null;
            created_at: number;
          }
        | undefined;

      if (existing) {
        return {
          id: existing.id,
          idempotencyKey: existing.idempotency_key,
          userId: existing.user_id,
          currency: toSharedCurrency(existing.currency),
          delta: existing.delta,
          balanceAfter: existing.balance_after,
          reason: existing.reason,
          refId: existing.ref_id ?? '',
          createdAt: new Date(existing.created_at).toISOString(),
          deduplicated: true,
        };
      }

      const col = dbCurrency === 'gold' ? 'gold' : 'diamonds';
      const user = this.db.db
        .prepare(`SELECT id, ${col} AS bal FROM users WHERE id = ?`)
        .get(params.userId) as { id: string; bal: number } | undefined;

      if (!user) {
        throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
      }

      let effectiveDelta = params.delta;
      let nextBal = user.bal + params.delta;
      if (nextBal < 0) {
        if (params.allowNegativeFloor) {
          effectiveDelta = -user.bal;
          nextBal = 0;
        } else {
          throw new HttpError(
            400,
            dbCurrency === 'gold' ? 'INSUFFICIENT_GOLD' : 'INSUFFICIENT_ROOM_CARDS',
            `Insufficient ${dbCurrency}: balance=${user.bal}, required=${Math.abs(params.delta)}`
          );
        }
      }

      const now = Date.now();
      this.db.db
        .prepare(`UPDATE users SET ${col} = ?, updated_at = ? WHERE id = ?`)
        .run(nextBal, now, params.userId);

      const entryId = randomId('ldg');
      this.db.db
        .prepare(
          `INSERT INTO ledger_entries
           (id, idempotency_key, user_id, currency, delta, balance_after, reason, ref_id, meta_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          entryId,
          params.idempotencyKey,
          params.userId,
          dbCurrency,
          effectiveDelta,
          nextBal,
          params.reason,
          params.refId ?? '',
          params.meta ? JSON.stringify(params.meta) : null,
          now
        );

      return {
        id: entryId,
        idempotencyKey: params.idempotencyKey,
        userId: params.userId,
        currency: toSharedCurrency(dbCurrency),
        delta: effectiveDelta,
        balanceAfter: nextBal,
        reason: params.reason,
        refId: params.refId ?? '',
        createdAt: new Date(now).toISOString(),
        deduplicated: false,
      };
    });
  }

  public getUserLedger(userId: string, limit = 50): LedgerEntry[] {
    const safeLimit = parsePositiveIntLimit(limit, 50, 100);
    const rows = this.db.db
      .prepare('SELECT * FROM ledger_entries WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(userId, safeLimit) as Array<{
      id: string;
      user_id: string;
      currency: DbCurrency;
      delta: number;
      balance_after: number;
      reason: string;
      ref_id: string | null;
      created_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      currency: toSharedCurrency(r.currency),
      delta: r.delta,
      balanceAfter: r.balance_after,
      reason: r.reason,
      refId: r.ref_id ?? '',
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public listShopProducts(): ShopItem[] {
    if (this.config.nodeEnv === 'production') return [];
    const rows = this.db.db
      .prepare('SELECT * FROM shop_products WHERE enabled = 1 ORDER BY sort_order ASC')
      .all() as Array<{
      id: string;
      name: string;
      description: string;
      category: string;
      price_cents: number;
      reward_gold: number;
      reward_diamonds: number;
      bonus_text: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      category: toSharedCategory(r.category),
      priceCents: r.price_cents,
      goldAmount: r.reward_gold,
      roomCardAmount: r.reward_diamonds,
      bonusTag: r.bonus_text || undefined,
    }));
  }

  // 当前提供的签名和下单适配器仅用于开发联调。
  private requirePaymentAdapter(provider: PaymentProvider): void {
    if (provider !== 'sandbox' && this.config.nodeEnv === 'production') {
      throw new HttpError(503, 'PAYMENT_UNAVAILABLE', '支付服务暂未开放');
    }
  }

  public createOrder(
    userId: string,
    productId: string,
    rawProvider?: string,
    rawIdempotencyKey?: string
  ): OrderWithPayParams {
    const provider = this.normalizeProvider(rawProvider);
    this.requirePaymentAdapter(provider);
    if (provider === 'sandbox' && !this.config.sandboxPayment) {
      throw new HttpError(403, 'SANDBOX_DISABLED', 'Sandbox payment mode is disabled');
    }

    const cleanIdemKey =
      typeof rawIdempotencyKey === 'string'
        ? rawIdempotencyKey.trim().slice(0, 128) || null
        : null;

    const findExistingByIdempotencyKey = (key: string): OrderWithPayParams | null => {
      const existing = this.db.db
        .prepare(
          `SELECT o.*, p.name AS product_name, p.description AS product_description,
                  p.category AS product_category, p.price_cents AS product_price_cents,
                  p.reward_gold, p.reward_diamonds, p.bonus_text
           FROM payment_orders o
           JOIN shop_products p ON p.id = o.product_id
           WHERE o.user_id = ? AND o.idempotency_key = ?`
        )
        .get(userId, key) as
        | {
            order_no: string;
            user_id: string;
            product_id: string;
            provider: string;
            amount_cents: number;
            status: string;
            paid_at: number | null;
            created_at: number;
            product_name: string;
            product_description: string;
            product_category: string;
            product_price_cents: number;
            reward_gold: number;
            reward_diamonds: number;
            bonus_text: string;
          }
        | undefined;
      if (!existing) return null;
      const existingProvider = this.normalizeProvider(existing.provider);
      if (existing.product_id !== productId || existingProvider !== provider) {
        throw new HttpError(
          409,
          'IDEMPOTENCY_KEY_CONFLICT',
          'Idempotency key already used for a different product or payment channel'
        );
      }
      const existingItem: ShopItem = {
        id: existing.product_id,
        name: existing.product_name,
        description: existing.product_description,
        category: toSharedCategory(existing.product_category),
        priceCents: existing.product_price_cents,
        goldAmount: existing.reward_gold,
        roomCardAmount: existing.reward_diamonds,
        bonusTag: existing.bonus_text || undefined,
      };
      const existingOrder: OrderWithPayParams = {
        orderId: existing.order_no,
        orderNo: existing.order_no,
        userId: existing.user_id,
        itemId: existing.product_id,
        itemName: existing.product_name,
        priceCents: existing.amount_cents,
        channel: toSharedChannel(existingProvider),
        status: toSharedOrderStatus(existing.status),
        createdAt: new Date(existing.created_at).toISOString(),
        paidAt: existing.paid_at ? new Date(existing.paid_at).toISOString() : undefined,
        deduplicated: true,
      };
      existingOrder.payParams = this.adapters[existingProvider].createPayParams(
        existingOrder,
        existingItem
      );
      return existingOrder;
    };

    if (cleanIdemKey) {
      const existingOrder = findExistingByIdempotencyKey(cleanIdemKey);
      if (existingOrder) {
        return existingOrder;
      }
    }

    const prodRow = this.db.db
      .prepare('SELECT * FROM shop_products WHERE id = ? AND enabled = 1')
      .get(productId) as
      | {
          id: string;
          name: string;
          description: string;
          category: string;
          price_cents: number;
          reward_gold: number;
          reward_diamonds: number;
          bonus_text: string;
        }
      | undefined;

    if (!prodRow) {
      throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Shop product not found');
    }

    const user = this.db.db
      .prepare('SELECT is_minor, age_group FROM users WHERE id = ?')
      .get(userId) as { is_minor: number; age_group: string } | undefined;
    if (user?.is_minor === 1) {
      if (user.age_group === 'under_8') {
        throw new HttpError(403, 'MINOR_PAYMENT_BLOCKED', '未满8周岁用户禁止充值付费');
      }
      if (user.age_group === '8_to_15' && prodRow.price_cents > 5000) {
        throw new HttpError(403, 'MINOR_PAYMENT_LIMIT', '8-15周岁用户单次充值不得超过50元');
      }
      if (user.age_group === '16_to_17' && prodRow.price_cents > 10000) {
        throw new HttpError(403, 'MINOR_PAYMENT_LIMIT', '16-17周岁用户单次充值不得超过100元');
      }
    }

    const now = Date.now();
    const id = randomId('ord');
    const orderNo = `YX${new Date(now).toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}${randomDigits(6)}`;

    try {
      this.db.db
        .prepare(
          `INSERT INTO payment_orders
           (id, order_no, user_id, product_id, provider, amount_cents, status, idempotency_key, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
        )
        .run(id, orderNo, userId, prodRow.id, provider, prodRow.price_cents, cleanIdemKey, now, now);
    } catch (err) {
      if (cleanIdemKey) {
        const raced = findExistingByIdempotencyKey(cleanIdemKey);
        if (raced) {
          return raced;
        }
      }
      throw err;
    }

    const item: ShopItem = {
      id: prodRow.id,
      name: prodRow.name,
      description: prodRow.description,
      category: toSharedCategory(prodRow.category),
      priceCents: prodRow.price_cents,
      goldAmount: prodRow.reward_gold,
      roomCardAmount: prodRow.reward_diamonds,
      bonusTag: prodRow.bonus_text || undefined,
    };

    const order: OrderWithPayParams = {
      orderId: orderNo,
      orderNo,
      userId,
      itemId: prodRow.id,
      itemName: prodRow.name,
      priceCents: prodRow.price_cents,
      channel: toSharedChannel(provider),
      status: 'PENDING',
      createdAt: new Date(now).toISOString(),
    };
    order.payParams = this.adapters[provider].createPayParams(order, item);
    return order;
  }

  public handlePaymentCallback(params: {
    provider: PaymentProvider;
    payload: Record<string, unknown>;
    signature: string;
    skipSignatureCheck?: boolean;
  }): { order: OrderRecord; deduplicated: boolean; gold: number; roomCards: number } {
    this.requirePaymentAdapter(params.provider);
    const adapter = this.adapters[params.provider];
    if (!adapter) {
      throw new HttpError(400, 'INVALID_PROVIDER', 'Unsupported payment provider');
    }
    if (params.provider === 'sandbox' && !this.config.sandboxPayment) {
      throw new HttpError(403, 'SANDBOX_DISABLED', 'Sandbox payment mode is disabled');
    }
    if (!params.skipSignatureCheck) {
      const valid = adapter.verifyCallbackSignature(params.payload, params.signature);
      if (!valid) {
        throw new HttpError(401, 'INVALID_SIGNATURE', 'Payment webhook signature verification failed');
      }
    }

    const orderNo = String(params.payload.orderNo ?? params.payload.orderId ?? '');
    const providerTradeNo = String(
      params.payload.providerTradeNo ?? `${params.provider}_tx_${orderNo}`
    );
    const rawAmount = params.payload.amountCents ?? params.payload.priceCents;
    const amountCents = typeof rawAmount === 'number' ? rawAmount : Number(rawAmount);
    const callbackKey = String(
      params.payload.callbackIdempotencyKey ?? `pay_cb:${params.provider}:${orderNo}`
    );

    if (!orderNo) {
      throw new HttpError(400, 'MISSING_ORDER_NO', 'orderNo is required');
    }

    return this.db.transaction(() => {
      const orderRow = this.db.db
        .prepare(
          `SELECT o.*, p.name AS item_name, p.reward_gold, p.reward_diamonds
           FROM payment_orders o
           JOIN shop_products p ON p.id = o.product_id
           WHERE o.order_no = ?`
        )
        .get(orderNo) as
        | {
            id: string;
            order_no: string;
            user_id: string;
            product_id: string;
            item_name: string;
            provider: PaymentProvider;
            amount_cents: number;
            status: string;
            paid_at: number | null;
            created_at: number;
            reward_gold: number;
            reward_diamonds: number;
          }
        | undefined;

      if (!orderRow) {
        throw new HttpError(404, 'ORDER_NOT_FOUND', `Order ${orderNo} not found`);
      }

      if (orderRow.provider !== params.provider) {
        throw new HttpError(
          400,
          'PROVIDER_MISMATCH',
          `Callback provider '${params.provider}' does not match order provider '${orderRow.provider}'`
        );
      }

      if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents !== orderRow.amount_cents) {
        throw new HttpError(400, 'AMOUNT_MISMATCH', 'Callback amount does not match order amount');
      }

      if (orderRow.status === 'paid') {
        const bal = this.db.db
          .prepare('SELECT gold, diamonds FROM users WHERE id = ?')
          .get(orderRow.user_id) as { gold: number; diamonds: number };
        return {
          order: {
            orderId: orderRow.order_no,
            userId: orderRow.user_id,
            itemId: orderRow.product_id,
            itemName: orderRow.item_name,
            priceCents: orderRow.amount_cents,
            channel: toSharedChannel(orderRow.provider),
            status: 'PAID',
            createdAt: new Date(orderRow.created_at).toISOString(),
            paidAt: orderRow.paid_at ? new Date(orderRow.paid_at).toISOString() : undefined,
          },
          deduplicated: true,
          gold: bal.gold,
          roomCards: bal.diamonds,
        };
      }

      const now = Date.now();
      this.db.db
        .prepare(
          `UPDATE payment_orders
           SET status = 'paid', provider_trade_no = ?, callback_idempotency_key = ?, paid_at = ?, updated_at = ?
           WHERE id = ? AND status = 'pending'`
        )
        .run(providerTradeNo, callbackKey, now, now, orderRow.id);

      if (orderRow.reward_gold > 0) {
        this.applyLedgerChange({
          userId: orderRow.user_id,
          currency: 'GOLD',
          delta: orderRow.reward_gold,
          reason: 'shop_purchase',
          idempotencyKey: `order:${orderRow.order_no}:gold`,
          refId: orderRow.order_no,
        });
      }
      if (orderRow.reward_diamonds > 0) {
        this.applyLedgerChange({
          userId: orderRow.user_id,
          currency: 'ROOM_CARD',
          delta: orderRow.reward_diamonds,
          reason: 'shop_purchase',
          idempotencyKey: `order:${orderRow.order_no}:diamonds`,
          refId: orderRow.order_no,
        });
      }

      const bal = this.db.db
        .prepare('SELECT gold, diamonds FROM users WHERE id = ?')
        .get(orderRow.user_id) as { gold: number; diamonds: number };

      return {
        order: {
          orderId: orderRow.order_no,
          userId: orderRow.user_id,
          itemId: orderRow.product_id,
          itemName: orderRow.item_name,
          priceCents: orderRow.amount_cents,
          channel: toSharedChannel(orderRow.provider),
          status: 'PAID',
          createdAt: new Date(orderRow.created_at).toISOString(),
          paidAt: new Date(now).toISOString(),
        },
        deduplicated: false,
        gold: bal.gold,
        roomCards: bal.diamonds,
      };
    });
  }

  public sandboxPayOrder(userId: string, orderNo: string) {
    if (!this.config.sandboxPayment) {
      throw new HttpError(403, 'SANDBOX_DISABLED', 'Sandbox payment mode is disabled');
    }
    const orderRow = this.db.db
      .prepare('SELECT * FROM payment_orders WHERE order_no = ? AND user_id = ?')
      .get(orderNo, userId) as
      | { order_no: string; provider: PaymentProvider; amount_cents: number }
      | undefined;

    if (!orderRow) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    if (orderRow.provider !== 'sandbox') {
      throw new HttpError(400, 'PROVIDER_MISMATCH', '仅沙箱订单支持模拟兑换');
    }

    return this.handlePaymentCallback({
      provider: orderRow.provider,
      payload: {
        orderNo: orderRow.order_no,
        amountCents: orderRow.amount_cents,
        providerTradeNo: `sandbox_tx_${orderRow.order_no}`,
      },
      signature: '',
      skipSignatureCheck: true,
    });
  }

  public listUserOrders(userId: string, limit = 30): OrderRecord[] {
    const safeLimit = parsePositiveIntLimit(limit, 30, 100);
    const rows = this.db.db
      .prepare(
        `SELECT o.*, p.name AS item_name
         FROM payment_orders o
         JOIN shop_products p ON p.id = o.product_id
         WHERE o.user_id = ?
         ORDER BY o.created_at DESC LIMIT ?`
      )
      .all(userId, safeLimit) as Array<{
      order_no: string;
      user_id: string;
      product_id: string;
      item_name: string;
      provider: PaymentProvider;
      amount_cents: number;
      status: string;
      paid_at: number | null;
      created_at: number;
    }>;

    return rows.map((r) => ({
      orderId: r.order_no,
      userId: r.user_id,
      itemId: r.product_id,
      itemName: r.item_name,
      priceCents: r.amount_cents,
      channel: toSharedChannel(r.provider),
      status: toSharedOrderStatus(r.status),
      createdAt: new Date(r.created_at).toISOString(),
      paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : undefined,
    }));
  }

  public getCheckinStatus(userId: string): DailyCheckInStatus {
    const today = todayStr();
    const yesterday = yesterdayStr();
    const todayRow = this.db.db
      .prepare('SELECT streak_day FROM daily_checkins WHERE user_id = ? AND checkin_date = ?')
      .get(userId, today) as { streak_day: number } | undefined;
    const yesterdayRow = this.db.db
      .prepare('SELECT streak_day FROM daily_checkins WHERE user_id = ? AND checkin_date = ?')
      .get(userId, yesterday) as { streak_day: number } | undefined;

    const streakDays = todayRow
      ? todayRow.streak_day
      : yesterdayRow
        ? yesterdayRow.streak_day
        : 0;

    return {
      checkedInToday: Boolean(todayRow),
      streakDays,
      rewards: CHECKIN_REWARDS.map((r, idx) => ({
        day: idx + 1,
        gold: r.gold,
        roomCards: r.roomCards,
        claimed: idx + 1 <= streakDays,
      })),
    };
  }

  public claimDailyCheckin(userId: string) {
    const today = todayStr();
    const yesterday = yesterdayStr();
    return this.db.transaction(() => {
      const existing = this.db.db
        .prepare('SELECT * FROM daily_checkins WHERE user_id = ? AND checkin_date = ?')
        .get(userId, today);
      if (existing) {
        throw new HttpError(409, 'ALREADY_CHECKED_IN', 'You have already checked in today');
      }

      const prev = this.db.db
        .prepare('SELECT streak_day FROM daily_checkins WHERE user_id = ? AND checkin_date = ?')
        .get(userId, yesterday) as { streak_day: number } | undefined;

      const streakDay = prev ? (prev.streak_day % 7) + 1 : 1;
      const reward = CHECKIN_REWARDS[streakDay - 1];
      const now = Date.now();

      this.db.db
        .prepare(
          `INSERT INTO daily_checkins (user_id, checkin_date, streak_day, reward_gold, reward_diamonds, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(userId, today, streakDay, reward.gold, reward.roomCards, now);

      const goldEntry = this.applyLedgerChange({
        userId,
        currency: 'GOLD',
        delta: reward.gold,
        reason: 'daily_checkin',
        idempotencyKey: `checkin:${userId}:${today}:gold`,
      });
      const cardEntry = this.applyLedgerChange({
        userId,
        currency: 'ROOM_CARD',
        delta: reward.roomCards,
        reason: 'daily_checkin',
        idempotencyKey: `checkin:${userId}:${today}:diamonds`,
      });

      return {
        streakDays: streakDay,
        rewardGold: reward.gold,
        rewardRoomCards: reward.roomCards,
        gold: goldEntry.balanceAfter,
        roomCards: cardEntry.balanceAfter,
      };
    });
  }

  public listNoviceTasks(userId: string): TaskItem[] {
    const rows = this.db.db
      .prepare('SELECT * FROM user_tasks WHERE user_id = ?')
      .all(userId) as Array<{
      task_id: string;
      progress: number;
      target: number;
      claimed: number;
    }>;
    const map = new Map(rows.map((r) => [r.task_id, r]));
    const tasks = NOVICE_TASKS.filter(def =>
      def.id !== 'task_real_name' || this.config.nodeEnv !== 'production' || map.has(def.id)
    );
    return tasks.map((def) => {
      const state = map.get(def.id);
      return {
        id: def.id,
        title: def.title,
        description: def.description,
        progress: state?.progress ?? 0,
        target: def.target,
        rewardGold: def.rewardGold,
        rewardRoomCards: def.rewardRoomCards,
        claimed: state?.claimed === 1,
      };
    });
  }

  public advanceTask(userId: string, taskId: string, increment = 1): void {
    const def = NOVICE_TASKS.find((t) => t.id === taskId);
    if (!def) return;
    const now = Date.now();
    this.db.db
      .prepare(
        `INSERT INTO user_tasks (user_id, task_id, progress, target, claimed, updated_at)
         VALUES (?, ?, ?, ?, 0, ?)
         ON CONFLICT(user_id, task_id)
         DO UPDATE SET progress = MIN(target, progress + ?), updated_at = excluded.updated_at`
      )
      .run(userId, taskId, Math.min(def.target, increment), def.target, now, increment);
  }

  public claimNoviceTask(userId: string, taskId: string) {
    const def = NOVICE_TASKS.find((t) => t.id === taskId);
    if (!def) {
      throw new HttpError(404, 'TASK_NOT_FOUND', 'Task not found');
    }

    return this.db.transaction(() => {
      const row = this.db.db
        .prepare('SELECT * FROM user_tasks WHERE user_id = ? AND task_id = ?')
        .get(userId, taskId) as { progress: number; target: number; claimed: number } | undefined;

      if (!row || row.progress < def.target) {
        throw new HttpError(400, 'TASK_NOT_COMPLETED', 'Task has not been completed yet');
      }
      if (row.claimed === 1) {
        throw new HttpError(409, 'TASK_ALREADY_CLAIMED', 'Task reward already claimed');
      }

      this.db.db
        .prepare('UPDATE user_tasks SET claimed = 1, updated_at = ? WHERE user_id = ? AND task_id = ?')
        .run(Date.now(), userId, taskId);

      const goldEntry = this.applyLedgerChange({
        userId,
        currency: 'GOLD',
        delta: def.rewardGold,
        reason: 'novice_task',
        idempotencyKey: `task:${userId}:${taskId}:gold`,
        refId: taskId,
      });
      const cardEntry = this.applyLedgerChange({
        userId,
        currency: 'ROOM_CARD',
        delta: def.rewardRoomCards,
        reason: 'novice_task',
        idempotencyKey: `task:${userId}:${taskId}:diamonds`,
        refId: taskId,
      });

      return {
        taskId,
        rewardGold: def.rewardGold,
        rewardRoomCards: def.rewardRoomCards,
        gold: goldEntry.balanceAfter,
        roomCards: cardEntry.balanceAfter,
      };
    });
  }

  public getBankruptcyStatus(userId: string): BankruptcySubsidyStatus {
    const today = todayStr();
    const user = this.db.db.prepare('SELECT gold FROM users WHERE id = ?').get(userId) as
      | { gold: number }
      | undefined;
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');

    const row = this.db.db
      .prepare('SELECT claim_count FROM bankruptcy_claims WHERE user_id = ? AND claim_date = ?')
      .get(userId, today) as { claim_count: number } | undefined;

    const claimedToday = row?.claim_count ?? 0;
    return {
      eligible: user.gold < BANKRUPTCY_THRESHOLD && claimedToday < BANKRUPTCY_DAILY_LIMIT,
      thresholdGold: BANKRUPTCY_THRESHOLD,
      grantGold: BANKRUPTCY_GRANT_GOLD,
      claimedToday,
      dailyLimit: BANKRUPTCY_DAILY_LIMIT,
    };
  }

  public claimBankruptcyRelief(userId: string) {
    const today = todayStr();
    return this.db.transaction(() => {
      const user = this.db.db.prepare('SELECT gold FROM users WHERE id = ?').get(userId) as
        | { gold: number }
        | undefined;
      if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
      if (user.gold >= BANKRUPTCY_THRESHOLD) {
        throw new HttpError(
          400,
          'NOT_BANKRUPT',
          `Gold must be below ${BANKRUPTCY_THRESHOLD} to claim bankruptcy relief`
        );
      }

      const row = this.db.db
        .prepare('SELECT claim_count, total_gold FROM bankruptcy_claims WHERE user_id = ? AND claim_date = ?')
        .get(userId, today) as { claim_count: number; total_gold: number } | undefined;

      const nextCount = (row?.claim_count ?? 0) + 1;
      if (nextCount > BANKRUPTCY_DAILY_LIMIT) {
        throw new HttpError(
          429,
          'BANKRUPTCY_LIMIT_REACHED',
          `Daily bankruptcy relief limit (${BANKRUPTCY_DAILY_LIMIT}) reached`
        );
      }

      const now = Date.now();
      this.db.db
        .prepare(
          `INSERT INTO bankruptcy_claims (user_id, claim_date, claim_count, total_gold, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, claim_date)
           DO UPDATE SET claim_count = ?, total_gold = total_gold + ?, updated_at = excluded.updated_at`
        )
        .run(
          userId,
          today,
          nextCount,
          BANKRUPTCY_GRANT_GOLD,
          now,
          nextCount,
          BANKRUPTCY_GRANT_GOLD
        );

      const entry = this.applyLedgerChange({
        userId,
        currency: 'GOLD',
        delta: BANKRUPTCY_GRANT_GOLD,
        reason: 'bankruptcy_relief',
        idempotencyKey: `bankruptcy:${userId}:${today}:${nextCount}`,
      });

      return {
        grantGold: BANKRUPTCY_GRANT_GOLD,
        claimedToday: nextCount,
        dailyLimit: BANKRUPTCY_DAILY_LIMIT,
        gold: entry.balanceAfter,
      };
    });
  }

  public grantTestMaxAssets(userId: string): {
    gold: number;
    roomCards: number;
    grantedGold: number;
    grantedRoomCards: number;
  } {
    if (!this.config.testMaxAssets) {
      throw new HttpError(403, 'TEST_MODE_DISABLED', 'Test max-assets mode is disabled');
    }

    return this.db.transaction(() => {
      const user = this.db.db
        .prepare('SELECT gold, diamonds FROM users WHERE id = ?')
        .get(userId) as { gold: number; diamonds: number } | undefined;
      if (!user) {
        throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
      }

      const grantedGold = Math.max(0, TEST_MAX_GOLD - user.gold);
      const grantedRoomCards = Math.max(0, TEST_MAX_YUANBAO - user.diamonds);
      const batchId = randomId('devmax');

      let finalGold = user.gold;
      let finalRoomCards = user.diamonds;

      if (grantedGold > 0) {
        const entry = this.applyLedgerChange({
          userId,
          currency: 'GOLD',
          delta: grantedGold,
          reason: 'dev_max_assets',
          idempotencyKey: `dev_max_assets:${userId}:${batchId}:gold`,
          refId: batchId,
        });
        finalGold = entry.balanceAfter;
      }

      if (grantedRoomCards > 0) {
        const entry = this.applyLedgerChange({
          userId,
          currency: 'ROOM_CARD',
          delta: grantedRoomCards,
          reason: 'dev_max_assets',
          idempotencyKey: `dev_max_assets:${userId}:${batchId}:diamonds`,
          refId: batchId,
        });
        finalRoomCards = entry.balanceAfter;
      }

      return {
        gold: finalGold,
        roomCards: finalRoomCards,
        grantedGold,
        grantedRoomCards,
      };
    });
  }
}
