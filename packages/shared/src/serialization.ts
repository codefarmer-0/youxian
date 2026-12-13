import { assertGameInvariants, cloneGameState } from './engine.js';
import type { GamePhase, GameState, SerializedGameEnvelope } from './types.js';

export const GAME_STATE_SCHEMA_VERSION = 1;

const VALID_PHASES = new Set<GamePhase>([
  'IDLE',
  'DEALING',
  'WAIT_DISCARD',
  'WAIT_CLAIM',
  'ROUND_END',
  'MATCH_END',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSeatIndex(value: unknown): boolean {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function isIntegerArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((n) => typeof n === 'number' && Number.isInteger(n));
}

function validateGameStateShape(raw: unknown): asserts raw is GameState {
  if (!isRecord(raw)) {
    throw new Error('Invalid saved game state: expected object');
  }
  if (typeof raw.seed !== 'number' || !Number.isFinite(raw.seed)) {
    throw new Error('Invalid saved game state: invalid seed');
  }
  if (typeof raw.rngState !== 'number' || !Number.isFinite(raw.rngState)) {
    throw new Error('Invalid saved game state: invalid rngState');
  }
  if (typeof raw.roundIndex !== 'number' || !Number.isInteger(raw.roundIndex) || raw.roundIndex < 0) {
    throw new Error('Invalid saved game state: invalid roundIndex');
  }
  if (typeof raw.totalRounds !== 'number' || !Number.isInteger(raw.totalRounds) || raw.totalRounds <= 0) {
    throw new Error('Invalid saved game state: invalid totalRounds');
  }
  if (typeof raw.phase !== 'string' || !VALID_PHASES.has(raw.phase as GamePhase)) {
    throw new Error(`Invalid saved game state: unsupported phase "${String(raw.phase)}"`);
  }
  if (!isSeatIndex(raw.dealerSeat) || !isSeatIndex(raw.currentTurnSeat)) {
    throw new Error('Invalid saved game state: invalid dealerSeat or currentTurnSeat');
  }
  if (typeof raw.dealerStreak !== 'number' || !Number.isInteger(raw.dealerStreak) || raw.dealerStreak < 0) {
    throw new Error('Invalid saved game state: invalid dealerStreak');
  }
  if (!isIntegerArray(raw.deck)) {
    throw new Error('Invalid saved game state: invalid deck array');
  }
  if (!Array.isArray(raw.players) || raw.players.length !== 4) {
    throw new Error('Invalid saved game state: players must be a 4-element array');
  }
  for (let i = 0; i < 4; i++) {
    const p = raw.players[i];
    if (!isRecord(p) || p.seat !== i) {
      throw new Error(`Invalid saved game state: player at index ${i} has invalid seat`);
    }
    if (!isIntegerArray(p.hand) || !isIntegerArray(p.discards)) {
      throw new Error(`Invalid saved game state: player ${i} has invalid hand or discards`);
    }
    if (p.discardSources !== undefined && (
      !Array.isArray(p.discardSources) || p.discardSources.length !== p.discards.length ||
      p.discardSources.some(source => source !== null && source !== 'DISCARD' && source !== 'DECK')
    )) {
      throw new Error(`Invalid saved game state: player ${i} has invalid discard sources`);
    }
    if (!Array.isArray(p.melds)) {
      throw new Error(`Invalid saved game state: player ${i} melds must be an array`);
    }
    for (const m of p.melds) {
      if (!isRecord(m) || typeof m.type !== 'string' || !isIntegerArray(m.tiles)) {
        throw new Error(`Invalid saved game state: player ${i} contains malformed meld`);
      }
    }
    if (!isIntegerArray(p.passedPeng) || !isIntegerArray(p.passedChi)) {
      throw new Error(`Invalid saved game state: player ${i} has invalid passed lists`);
    }
    if (typeof p.totalScore !== 'number' || !Number.isFinite(p.totalScore)) {
      throw new Error(`Invalid saved game state: player ${i} has invalid totalScore`);
    }
  }
  if (!isRecord(raw.config) || raw.config.maxPlayers !== 4) {
    throw new Error('Invalid saved game state: invalid room config');
  }
  if (!Array.isArray(raw.pendingClaims) || !Array.isArray(raw.actionScoreLog) || !Array.isArray(raw.roundHistory)) {
    throw new Error('Invalid saved game state: pendingClaims, actionScoreLog and roundHistory must be arrays');
  }
  if (typeof raw.seq !== 'number' || !Number.isInteger(raw.seq) || raw.seq < 0) {
    throw new Error('Invalid saved game state: invalid seq');
  }
  if (raw.activeTile !== null) {
    if (
      !isRecord(raw.activeTile) ||
      typeof raw.activeTile.tileId !== 'number' ||
      !Number.isInteger(raw.activeTile.tileId) ||
      !isSeatIndex(raw.activeTile.fromSeat) ||
      (raw.activeTile.source !== 'DECK' && raw.activeTile.source !== 'DISCARD')
    ) {
      throw new Error('Invalid saved game state: malformed activeTile');
    }
  }
}

/**
 * 将牌局状态序列化为带版本号与完整性校验的 JSON 字符串（用于单机存档与断点续玩）。
 * 序列化前执行 `assertGameInvariants`，防止写入损坏状态。
 */
export function serializeGameState<TMeta = Record<string, unknown>>(
  state: GameState,
  meta?: TMeta,
): string {
  assertGameInvariants(state);
  const envelope: SerializedGameEnvelope<TMeta> = {
    version: GAME_STATE_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    state: cloneGameState(state),
    ...(meta !== undefined ? { meta } : {}),
  };
  return JSON.stringify(envelope);
}

/**
 * 反序列化并严格校验单机存档 JSON（校验版本号、字段结构完整性及 80 张守恒/零和不变量）。
 * 若存档损坏、版本不兼容或数据被篡改，抛出明确错误，避免客户端崩溃。
 */
export function deserializeGameState<TMeta = Record<string, unknown>>(
  raw: string,
): SerializedGameEnvelope<TMeta> {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new Error('Invalid saved game payload: empty string');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid saved game JSON: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (!isRecord(parsed)) {
    throw new Error('Invalid saved game envelope: expected JSON object');
  }

  if (parsed.version !== GAME_STATE_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported saved game schema version: expected ${GAME_STATE_SCHEMA_VERSION}, got ${String(parsed.version)}`,
    );
  }

  if (typeof parsed.savedAt !== 'string' || parsed.savedAt.length === 0) {
    throw new Error('Invalid saved game envelope: missing savedAt timestamp');
  }

  validateGameStateShape(parsed.state);
  const restored = cloneGameState(parsed.state);
  assertGameInvariants(restored);

  return {
    version: parsed.version,
    savedAt: parsed.savedAt,
    state: restored,
    meta: parsed.meta as TMeta | undefined,
  };
}

/** 安全反序列化辅助（不抛异常，便于客户端直接读取 localStorage） */
export function tryDeserializeGameState<TMeta = Record<string, unknown>>(
  raw: string | null | undefined,
):
  | { ok: true; data: SerializedGameEnvelope<TMeta> }
  | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'No saved game data found' };
  }
  try {
    return { ok: true, data: deserializeGameState<TMeta>(raw) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
