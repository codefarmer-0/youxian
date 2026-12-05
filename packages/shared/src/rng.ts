import { TOTAL_TILES } from './constants.js';
import type { TileId } from './types.js';

/**
 * 确定性 Mulberry32 伪随机数生成器（纯函数，状态可序列化用于回放与复盘）
 */
export function normalizeSeed(seed: number): number {
  const s = Math.floor(seed) >>> 0;
  return s === 0 ? 0x9e3779b9 : s;
}

export function nextRandom(rngState: number): { value: number; nextState: number } {
  let t = (rngState + 0x6d2b79f5) >>> 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

export function createStandardDeck(): TileId[] {
  const deck: TileId[] = new Array(TOTAL_TILES);
  for (let i = 0; i < TOTAL_TILES; i++) {
    deck[i] = i;
  }
  return deck;
}

export function shuffleDeck(rngState: number): { deck: TileId[]; rngState: number } {
  const deck = createStandardDeck();
  let state = normalizeSeed(rngState);
  for (let i = deck.length - 1; i > 0; i--) {
    const step = nextRandom(state);
    state = step.nextState;
    const j = Math.floor(step.value * (i + 1));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return { deck, rngState: state };
}
