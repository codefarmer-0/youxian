import {
  codeToRank,
  getOppositeCaseCode,
  tileIdToCode,
} from './constants.js';
import type {
  ChiOption,
  HuType,
  Meld,
  SeatIndex,
  TileCode,
  TileId,
  TileSource,
} from './types.js';

/** 统计 1..20 每种牌码的张数 */
export function countTilesByCode(tiles: readonly TileId[]): number[] {
  const counts = new Array<number>(21).fill(0);
  for (const id of tiles) {
    counts[tileIdToCode(id)]++;
  }
  return counts;
}

/** 按牌码分组物理牌 ID（从小到大排序） */
export function groupTilesByCode(tiles: readonly TileId[]): Map<TileCode, TileId[]> {
  const map = new Map<TileCode, TileId[]>();
  const sorted = [...tiles].sort((a, b) => a - b);
  for (const id of sorted) {
    const code = tileIdToCode(id);
    const list = map.get(code);
    if (list) {
      list.push(id);
    } else {
      map.set(code, [id]);
    }
  }
  return map;
}

/** 找出手牌中的“手坎”（3张完全相同的牌，不可拆开用于吃牌/下比） */
export function getKanCodes(hand: readonly TileId[]): Set<TileCode> {
  const counts = countTilesByCode(hand);
  const kans = new Set<TileCode>();
  for (let c = 1; c <= 20; c++) {
    if (counts[c] >= 3) {
      kans.add(c as TileCode);
    }
  }
  return kans;
}

/**
 * 三大、四清只计碰、偎、坎、跑，提牌不计组数。
 * 用于闲逸碰胡三大（已有2组第3次碰/偎）、四清（已有3组第4次碰/偎）及五福报警的精确判定。
 */
export function countEffectiveTripletOrQuadGroups(
  hand: readonly TileId[],
  tableMelds: readonly Meld[],
): number {
  let count = 0;
  for (const m of tableMelds) {
    if (
      m.type === 'PENG' ||
      m.type === 'SAO' ||
      m.type === 'CHOU_SAO' ||
      m.type === 'KAN' ||
      m.type === 'PAO'
    ) {
      count += 1;
    }
  }
  for (const n of countTilesByCode(hand)) if (n === 3) count++;
  return count;
}

export function hasWuFuPair(hand: readonly TileId[], melds: readonly Meld[]): boolean {
  if (melds.some(m => m.type !== 'PENG' && m.type !== 'SAO' && m.type !== 'CHOU_SAO' && m.type !== 'KAN')) return false;
  const counts = countTilesByCode(hand);
  return hand.length + melds.length * 3 === 14 && counts.includes(2) &&
    counts.filter(n => n === 3).length + melds.length === 4;
}

export function isConcealedWei(hand: readonly TileId[], passedPeng: readonly TileCode[], tileId: TileId): boolean {
  const code = tileIdToCode(tileId);
  return !passedPeng.includes(code) && countTilesByCode(hand)[code] === 2;
}

/** 已有一龙时，第 4 张能提或跑即成双龙，与剩余散牌无关。 */
export function secondDragonIndex(
  hand: readonly TileId[], melds: readonly Meld[], code: TileCode, source: TileSource,
): number | null {
  const index = melds.findIndex(m => m.tileCode === code && (
    m.type === 'KAN' || m.type === 'SAO' || m.type === 'CHOU_SAO' ||
    (source === 'DECK' && m.type === 'PENG')
  ));
  if (index >= 0) return index;
  return countTilesByCode(hand)[code] === 3 ? -1 : null;
}

/** 给定目标牌码，返回所有可与该牌组成 3 张吃牌门子的“另外 2 张牌码组合” */
export function getChiPartnerCodePairs(targetCode: TileCode): [TileCode, TileCode][] {
  const rank = codeToRank(targetCode);
  const base = targetCode <= 10 ? 0 : 10;
  const pairs: [TileCode, TileCode][] = [];

  // 1. 同大小写顺子
  if (rank >= 3) {
    pairs.push([(base + rank - 2) as TileCode, (base + rank - 1) as TileCode]);
  }
  if (rank >= 2 && rank <= 9) {
    pairs.push([(base + rank - 1) as TileCode, (base + rank + 1) as TileCode]);
  }
  if (rank <= 8) {
    pairs.push([(base + rank + 1) as TileCode, (base + rank + 2) as TileCode]);
  }

  // 2. 同大小写二七十 / 贰柒拾
  if (rank === 2) {
    pairs.push([(base + 7) as TileCode, (base + 10) as TileCode]);
  } else if (rank === 7) {
    pairs.push([(base + 2) as TileCode, (base + 10) as TileCode]);
  } else if (rank === 10) {
    pairs.push([(base + 2) as TileCode, (base + 7) as TileCode]);
  }

  // 3. 绞牌（大小三搭）
  const opp = getOppositeCaseCode(targetCode);
  pairs.push([targetCode, opp]);
  pairs.push([opp, opp]);

  return pairs;
}

function takeOneByCode(pool: Map<TileCode, TileId[]>, code: TileCode): TileId | null {
  const list = pool.get(code);
  if (!list || list.length === 0) return null;
  return list.shift()!;
}

function clonePool(pool: Map<TileCode, TileId[]>): Map<TileCode, TileId[]> {
  const next = new Map<TileCode, TileId[]>();
  for (const [k, v] of pool.entries()) {
    if (v.length > 0) {
      next.set(k, [...v]);
    }
  }
  return next;
}

/**
 * 枚举所有合法的吃牌方案（严格执行湖南攸县碰胡“下比”规则与“不拆手坎”规则）
 */
export function findChiOptions(hand: readonly TileId[], targetTileId: TileId): ChiOption[] {
  const targetCode = tileIdToCode(targetTileId);
  const fullCounts = countTilesByCode(hand);

  // 若手中已有 3 张同牌（手坎），该牌只能提/跑/破跑胡，不能吃
  if (fullCounts[targetCode] >= 3) {
    return [];
  }

  // 构建可参与吃/比的可用牌池：排除所有手坎（>=3张同牌）
  const basePool = new Map<TileCode, TileId[]>();
  const grouped = groupTilesByCode(hand);
  for (const [code, ids] of grouped.entries()) {
    if (ids.length < 3) {
      basePool.set(code, [...ids]);
    }
  }

  const results: ChiOption[] = [];
  const seenKeys = new Set<string>();

  const partnerPairs = getChiPartnerCodePairs(targetCode);

  for (const [c1, c2] of partnerPairs) {
    const poolAfterFirst = clonePool(basePool);
    const id1 = takeOneByCode(poolAfterFirst, c1);
    if (id1 === null) continue;
    const id2 = takeOneByCode(poolAfterFirst, c2);
    if (id2 === null) continue;

    // 递归解决剩余相同 targetCode 的强制“下比”
    const biChains = resolveMandatoryBi(poolAfterFirst, targetCode);
    for (const biGroups of biChains) {
      const firstCodes = [c1, c2].sort((a, b) => a - b);
      const biKey = biGroups
        .map((g) => g.map(tileIdToCode).sort((a, b) => a - b).join(','))
        .sort()
        .join('|');
      const dedupeKey = `${firstCodes.join(',')}#${biKey}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        results.push({
          tiles: [id1, id2],
          biGroups,
        });
      }
    }
  }

  return results;
}

function resolveMandatoryBi(
  pool: Map<TileCode, TileId[]>,
  targetCode: TileCode,
): TileId[][][] {
  const remainingTarget = pool.get(targetCode)?.length ?? 0;
  if (remainingTarget === 0) {
    return [[]];
  }

  const solutions: TileId[][][] = [];
  const partners = getChiPartnerCodePairs(targetCode);

  for (const [c1, c2] of partners) {
    const nextPool = clonePool(pool);
    const selfTile = takeOneByCode(nextPool, targetCode);
    if (selfTile === null) continue;
    const id1 = takeOneByCode(nextPool, c1);
    if (id1 === null) continue;
    const id2 = takeOneByCode(nextPool, c2);
    if (id2 === null) continue;

    const group: TileId[] = [selfTile, id1, id2];
    const subChains = resolveMandatoryBi(nextPool, targetCode);
    for (const sub of subChains) {
      solutions.push([group, ...sub]);
    }
  }

  return solutions;
}

/** 将手牌按字牌列自动理牌（最多 maxColumns 列，同类优先竖叠，再按顺子/大小写排序） */
export function groupHandIntoColumns(hand: readonly TileId[], maxColumns = 10): TileId[][] {
  const grouped = groupTilesByCode(hand);
  const columns: TileId[][] = [];

  // 1. 坎/对子各自独立成列（按小写 1..10 再大写 11..20）
  const singles: TileId[] = [];
  for (let c = 1; c <= 20; c++) {
    const ids = grouped.get(c as TileCode);
    if (!ids || ids.length === 0) continue;
    if (ids.length >= 2) {
      columns.push([...ids]);
    } else {
      singles.push(ids[0]);
    }
  }

  // 2. 单张尽量按顺子/二七十/同数字配对，减少列数
  const used = new Set<TileId>();
  const singleByCode = new Map<TileCode, TileId>();
  for (const id of singles) {
    singleByCode.set(tileIdToCode(id), id);
  }

  // 二七十 / 贰柒拾
  for (const base of [0, 10]) {
    const a = singleByCode.get((base + 2) as TileCode);
    const b = singleByCode.get((base + 7) as TileCode);
    const c = singleByCode.get((base + 10) as TileCode);
    if (a !== undefined && b !== undefined && c !== undefined && !used.has(a) && !used.has(b) && !used.has(c)) {
      columns.push([a, b, c]);
      used.add(a);
      used.add(b);
      used.add(c);
    }
  }

  // 连续三张顺子
  for (const base of [0, 10]) {
    for (let r = 1; r <= 8; r++) {
      const a = singleByCode.get((base + r) as TileCode);
      const b = singleByCode.get((base + r + 1) as TileCode);
      const c = singleByCode.get((base + r + 2) as TileCode);
      if (a !== undefined && b !== undefined && c !== undefined && !used.has(a) && !used.has(b) && !used.has(c)) {
        columns.push([a, b, c]);
        used.add(a);
        used.add(b);
        used.add(c);
      }
    }
  }

  // 剩余单张放入列
  const leftovers = singles.filter((id) => !used.has(id));
  for (const id of leftovers) {
    columns.push([id]);
  }

  // 若超过 maxColumns，将长度 < 3 的单张/散列合并（尽量合并相邻同大小写牌）
  while (columns.length > maxColumns) {
    // 找两个长度最小且合计 <= 4 的列合并
    let bestI = -1;
    let bestJ = -1;
    let bestScore = Infinity;
    for (let i = 0; i < columns.length; i++) {
      if (columns[i].length >= 3) continue;
      for (let j = i + 1; j < columns.length; j++) {
        if (columns[i].length + columns[j].length > 4) continue;
        // 避免把坎拆/合并到 3 张同牌列
        if (columns[j].length >= 3) continue;
        const cA = tileIdToCode(columns[i][0]);
        const cB = tileIdToCode(columns[j][0]);
        const sameCase = (cA <= 10) === (cB <= 10);
        const diff = Math.abs(codeToRank(cA) - codeToRank(cB));
        const score = (sameCase ? 0 : 10) + diff + (columns[i].length + columns[j].length) * 2;
        if (score < bestScore) {
          bestScore = score;
          bestI = i;
          bestJ = j;
        }
      }
    }
    if (bestI === -1 || bestJ === -1) {
      // 兜底合并最后两列
      const last = columns.pop()!;
      columns[columns.length - 1].push(...last);
    } else {
      columns[bestI].push(...columns[bestJ]);
      columns.splice(bestJ, 1);
    }
  }

  return columns;
}

// ============================================================
// 胡牌拆分与特殊起手牌型检测
// ============================================================

export interface HandMeldGroup {
  kind: 'KAN' | 'SEQ' | 'E2710' | 'JIAO';
  codes: [TileCode, TileCode, TileCode];
}

export interface HandDecomposition {
  handMelds: HandMeldGroup[];
  pairCode: TileCode | null;
}

/**
 * 递归将手牌计数拆分为全部合法 3 张门子 + （可选）1 对将牌。
 * 限制返回最多 maxResults 种不同拆分，避免组合爆炸。
 */
export function solveHandDecompositions(
  counts: number[],
  needPair: boolean,
  maxResults = 16,
): HandDecomposition[] {
  let total = 0;
  for (let c = 1; c <= 20; c++) total += counts[c];

  if (needPair) {
    if (total < 2 || (total - 2) % 3 !== 0) return [];
  } else {
    if (total % 3 !== 0) return [];
  }

  const results: HandDecomposition[] = [];
  const seen = new Set<string>();

  const solveTriplets = (work: number[], acc: HandMeldGroup[], pairCode: TileCode | null): void => {
    if (results.length >= maxResults) return;

    let first = 0;
    for (let c = 1; c <= 20; c++) {
      if (work[c] > 0) {
        first = c;
        break;
      }
    }
    if (first === 0) {
      const key =
        `${pairCode ?? 0}|` +
        acc
          .map((g) => `${g.kind}:${g.codes.join(',')}`)
          .sort()
          .join(';');
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ handMelds: [...acc], pairCode });
      }
      return;
    }

    const c = first as TileCode;
    const rank = codeToRank(c);

    // 1. 刻子/坎 (c, c, c)
    if (work[c] >= 3) {
      work[c] -= 3;
      acc.push({ kind: 'KAN', codes: [c, c, c] });
      solveTriplets(work, acc, pairCode);
      acc.pop();
      work[c] += 3;
    }

    // 2. 顺子 (c, c+1, c+2)
    if (rank <= 8 && work[c + 1] > 0 && work[c + 2] > 0) {
      work[c]--;
      work[c + 1]--;
      work[c + 2]--;
      acc.push({ kind: 'SEQ', codes: [c, (c + 1) as TileCode, (c + 2) as TileCode] });
      solveTriplets(work, acc, pairCode);
      acc.pop();
      work[c]++;
      work[c + 1]++;
      work[c + 2]++;
    }

    // 3. 二七十 / 贰柒拾
    if ((c === 2 && work[7] > 0 && work[10] > 0) || (c === 12 && work[17] > 0 && work[20] > 0)) {
      const mid = (c + 5) as TileCode;
      const hi = (c + 8) as TileCode;
      work[c]--;
      work[mid]--;
      work[hi]--;
      acc.push({ kind: 'E2710', codes: [c, mid, hi] });
      solveTriplets(work, acc, pairCode);
      acc.pop();
      work[c]++;
      work[mid]++;
      work[hi]++;
    }

    // 4. 绞牌（大小三搭）：因为 first 是最小未用牌码，若存在绞牌则 c 必 <= 10
    if (c <= 10) {
      const big = (c + 10) as TileCode;
      if (work[c] >= 2 && work[big] >= 1) {
        work[c] -= 2;
        work[big] -= 1;
        acc.push({ kind: 'JIAO', codes: [c, c, big] });
        solveTriplets(work, acc, pairCode);
        acc.pop();
        work[c] += 2;
        work[big] += 1;
      }
      if (work[c] >= 1 && work[big] >= 2) {
        work[c] -= 1;
        work[big] -= 2;
        acc.push({ kind: 'JIAO', codes: [c, big, big] });
        solveTriplets(work, acc, pairCode);
        acc.pop();
        work[c] += 1;
        work[big] += 2;
      }
    }
  };

  if (needPair) {
    // 优先尝试纯对子（counts[c] === 2）作将牌，避免将完整手坎优先拆作将牌消耗搜索配额
    for (const exactPairPass of [true, false]) {
      for (let c = 1; c <= 20; c++) {
        const matched = exactPairPass ? counts[c] === 2 : counts[c] >= 3;
        if (matched) {
          const work = [...counts];
          work[c] -= 2;
          solveTriplets(work, [], c as TileCode);
          if (results.length >= maxResults) break;
        }
      }
      if (results.length >= maxResults) break;
    }
  } else {
    solveTriplets([...counts], [], null);
  }

  return results;
}

/** 检测起手双龙/三龙（原始手牌含 >=2 组 4 张同牌） */
export function countOpeningFourOfAKinds(hand: readonly TileId[]): TileCode[] {
  const counts = countTilesByCode(hand);
  const dragons: TileCode[] = [];
  for (let c = 1; c <= 20; c++) {
    if (counts[c] === 4) {
      dragons.push(c as TileCode);
    }
  }
  return dragons;
}

/** 检测起手七小对（14张全为对子/4张算2对；若庄家15张则任意弃1张后为7对） */
export function isOpeningSevenPairs(hand: readonly TileId[]): boolean {
  const counts = countTilesByCode(hand);
  if (hand.length === 14) {
    let pairs = 0;
    for (let c = 1; c <= 20; c++) {
      if (counts[c] % 2 !== 0) return false;
      pairs += counts[c] / 2;
    }
    return pairs === 7;
  }
  if (hand.length === 15) {
    let oddCount = 0;
    let pairs = 0;
    for (let c = 1; c <= 20; c++) {
      if (counts[c] % 2 === 1) oddCount++;
      pairs += Math.floor(counts[c] / 2);
    }
    return oddCount === 1 && pairs === 7;
  }
  return false;
}

export interface HuCandidate {
  primaryHuType: HuType;
  /** 本次胡牌是否通过将牌张合成 4 张提/跑完成 */
  formedFourMeldType: 'TI' | 'PAO' | null;
  formedFourMeldCode: TileCode | null;
  /** 若由桌上的碰/扫/坎升级为提/跑，记录原门子索引 */
  upgradedMeldIndex: number | null;
  /** 碰后跑胡（原碰牌来自他人打出）时，由原出牌者一人包付 */
  packagePaySeat?: SeatIndex | null;
  /** 若胡牌张与手牌对子成碰/扫胡，记录成碰/扫的牌码 */
  formedTripletType: 'PENG' | 'SAO' | null;
  decomposition: HandDecomposition;
  /** 全部最终门子（供结算展示） */
  finalMelds: Meld[];
  /** 胡牌张 */
  winTileId: TileId | null;
}

/**
 * 将手牌拆分结果还原为具体的物理 TileId 门子列表（供结算面板展示）
 */
export function materializeHandMelds(
  tiles: readonly TileId[],
  decomp: HandDecomposition,
  formedTripletCode?: TileCode | null,
  formedTripletType?: 'PENG' | 'SAO' | null,
): Meld[] {
  const pool = groupTilesByCode(tiles);
  const melds: Meld[] = [];
  let taggedTriplet = false;

  for (const g of decomp.handMelds) {
    const picked: TileId[] = [];
    for (const code of g.codes) {
      const id = takeOneByCode(pool, code);
      if (id !== null) picked.push(id);
    }
    let mType: Meld['type'] = g.kind === 'KAN' ? 'KAN' : 'CHI';
    let displayLabel =
      g.kind === 'SEQ' ? '顺' :
      g.kind === 'E2710' ? '二七十' :
      g.kind === 'JIAO' ? '绞' :
      '坎';
    if (!taggedTriplet && g.kind === 'KAN' && formedTripletCode && g.codes[0] === formedTripletCode && formedTripletType) {
      mType = formedTripletType;
      displayLabel = formedTripletType === 'PENG' ? '碰' : '偎';
      taggedTriplet = true;
    }
    melds.push({
      type: mType,
      tiles: picked,
      tileCode: g.kind === 'KAN' ? g.codes[0] : undefined,
      displayLabel,
    });
  }

  if (decomp.pairCode !== null) {
    const p1 = takeOneByCode(pool, decomp.pairCode);
    const p2 = takeOneByCode(pool, decomp.pairCode);
    const pairTiles = [p1, p2].filter((x): x is TileId => x !== null);
    if (pairTiles.length > 0) {
      melds.push({
        type: 'KAN', // 结算展示中 pair 放最后，tile 长度为 2 即识别为将牌对子
        tiles: pairTiles,
        tileCode: decomp.pairCode,
        displayLabel: '将',
      });
    }
  }

  return melds;
}

/**
 * 综合评估某玩家在获得 candidateTileId（或开局/提跑后检查当前手牌 candidateTileId = null）时的全部合法胡牌方案。
 * 涵盖：平胡、碰胡、扫胡、跑胡、提胡、五福、天胡、地胡。
 */
export function evaluateHuCandidates(params: {
  hand: readonly TileId[];
  tableMelds: readonly Meld[];
  tiPaoCount: number;
  candidateTileId: TileId | null;
  source: TileSource;
  isSelfDraw: boolean;
  isOpeningTianHu?: boolean;
  isDealerFirstDiscardDiHu?: boolean;
  enableWuFu?: boolean;
  /** 出现两个 4 张同牌时是否直接判双龙（闲逸碰胡默认开启） */
  autoWinSpecialHand?: boolean;
  /** 是否已触发四清五福报警（传入时严格按报警状态判定五福/跑胡；false 且四清无吃无提跑时未报警胡牌算平胡） */
  wufuAlarm?: boolean;
}): HuCandidate[] {
  const {
    hand,
    tableMelds,
    tiPaoCount,
    candidateTileId,
    source,
    isSelfDraw,
    enableWuFu = true,
    autoWinSpecialHand = true,
  } = params;

  const candidates: HuCandidate[] = [];
  const existingEffectiveGroups = countEffectiveTripletOrQuadGroups(hand, tableMelds);
  const eligible = enableWuFu && tiPaoCount === 0 && existingEffectiveGroups === 4 && hasWuFuPair(hand, tableMelds);
  const isSiQingAlarmed = eligible && params.wufuAlarm === true;
  const isSiQingUnalarmed = eligible && !params.wufuAlarm;

  // 情况 A：检查当前手牌本身（例如天胡）
  if (candidateTileId === null) {
    const counts = countTilesByCode(hand);
    const needPair = tiPaoCount >= 1;
    const decomps = solveHandDecompositions(counts, needPair);
    for (const d of decomps) {
      const handMelds = materializeHandMelds(hand, d);
      const allMelds = [...tableMelds.map((m) => ({ ...m, tiles: [...m.tiles] })), ...handMelds];
      const primaryHuType = determinePrimaryHuType({
        baseKind: 'PING_HU',
        allMelds,
        formedFourMeldType: null,
        nextTiPao: tiPaoCount,
        isSiQingAlarmed,
        isSiQingUnalarmed,
        isOpeningTianHu: params.isOpeningTianHu,
        enableWuFu,
        autoWinSpecialHand,
      });
      candidates.push({
        primaryHuType,
        formedFourMeldType: null,
        formedFourMeldCode: null,
        upgradedMeldIndex: null,
        formedTripletType: null,
        decomposition: d,
        finalMelds: allMelds,
        winTileId: null,
      });
    }
    return candidates;
  }

  const targetCode = tileIdToCode(candidateTileId);
  const handCounts = countTilesByCode(hand);

  // 检查桌上是否有匹配的 扫/偎/坎 或 碰
  let saoMeldIdx = -1;
  let pengMeldIdx = -1;
  for (let i = 0; i < tableMelds.length; i++) {
    const m = tableMelds[i];
    if ((m.type === 'SAO' || m.type === 'CHOU_SAO' || m.type === 'KAN') && m.tileCode === targetCode) {
      saoMeldIdx = i;
    } else if (m.type === 'PENG' && m.tileCode === targetCode) {
      pengMeldIdx = i;
    }
  }

  const hasHandKanOfTarget = handCounts[targetCode] === 3;

  // 1. 提胡 / 跑胡 / 碰后跑胡 / 五福跑胡 / 双龙（通过桌上 扫/坎/碰 升级为 4 张）
  if (saoMeldIdx !== -1 || (pengMeldIdx !== -1 && source === 'DECK')) {
    const idx = saoMeldIdx !== -1 ? saoMeldIdx : pengMeldIdx;
    const upgradedMeld = tableMelds[idx];
    const fourType: 'TI' | 'PAO' = saoMeldIdx !== -1 && isSelfDraw ? 'TI' : 'PAO';
    const nextTiPao = tiPaoCount + 1;
    const decomps = solveHandDecompositions(handCounts, nextTiPao >= 1);
    for (const d of decomps) {
      const clonedTable = tableMelds.map((m, i) =>
        i === idx
          ? { ...m, type: fourType, tiles: [...m.tiles, candidateTileId], hidden: false }
          : { ...m, tiles: [...m.tiles] },
      );
      const handMelds = materializeHandMelds(hand, d);
      const allMelds = [...clonedTable, ...handMelds];
      const baseKind: HuType = fourType === 'TI' ? 'TI_HU' : 'PAO_HU';
      const primaryHuType = determinePrimaryHuType({
        baseKind,
        allMelds,
        formedFourMeldType: fourType,
        nextTiPao,
        isSiQingAlarmed,
        isSiQingUnalarmed,
        isDealerFirstDiscardDiHu: params.isDealerFirstDiscardDiHu,
        enableWuFu,
        autoWinSpecialHand,
      });
      // 闲逸碰胡：打出的牌被碰再跑胡，由原出牌者包付（双龙或未报警平胡除外）
      const packagePaySeat: SeatIndex | null =
        fourType === 'PAO' &&
        upgradedMeld.type === 'PENG' &&
        upgradedMeld.triggerSource === 'DISCARD' &&
        upgradedMeld.fromSeat !== undefined &&
        primaryHuType !== 'SHUANG_LONG' &&
        primaryHuType !== 'PING_HU'
          ? upgradedMeld.fromSeat
          : null;
      candidates.push({
        primaryHuType,
        formedFourMeldType: fourType,
        formedFourMeldCode: targetCode,
        upgradedMeldIndex: idx,
        packagePaySeat,
        formedTripletType: null,
        decomposition: d,
        finalMelds: allMelds,
        winTileId: candidateTileId,
      });
    }
  }

  // 2. 手中有坎(3张)，第4张到来 -> 提胡 / 跑胡 / 五福跑胡 / 双龙
  if (hasHandKanOfTarget) {
    const fourType: 'TI' | 'PAO' = isSelfDraw ? 'TI' : 'PAO';
    const nextTiPao = tiPaoCount + 1;
    const restCounts = [...handCounts];
    restCounts[targetCode] = 0;
    const decomps = solveHandDecompositions(restCounts, nextTiPao >= 1);
    const kanTiles = hand.filter((id) => tileIdToCode(id) === targetCode);
    const restTiles = hand.filter((id) => tileIdToCode(id) !== targetCode);
    for (const d of decomps) {
      const fourMeld: Meld = {
        type: fourType,
        tiles: [...kanTiles, candidateTileId],
        tileCode: targetCode,
        hidden: false,
        triggerSource: source,
      };
      const handMelds = materializeHandMelds(restTiles, d);
      const allMelds = [...tableMelds.map((m) => ({ ...m, tiles: [...m.tiles] })), fourMeld, ...handMelds];
      const baseKind: HuType = fourType === 'TI' ? 'TI_HU' : 'PAO_HU';
      const primaryHuType = determinePrimaryHuType({
        baseKind,
        allMelds,
        formedFourMeldType: fourType,
        nextTiPao,
        isSiQingAlarmed,
        isSiQingUnalarmed,
        isDealerFirstDiscardDiHu: params.isDealerFirstDiscardDiHu,
        enableWuFu,
        autoWinSpecialHand,
      });
      candidates.push({
        primaryHuType,
        formedFourMeldType: fourType,
        formedFourMeldCode: targetCode,
        upgradedMeldIndex: null,
        packagePaySeat: null,
        formedTripletType: null,
        decomposition: d,
        finalMelds: allMelds,
        winTileId: candidateTileId,
      });
    }
  }

  // 3. 常规胡 / 碰胡 / 偎胡 / 三大胡 / 四清胡 / 破跑胡 / 五福
  // 遵循“破跑不破提”：若是自摸触发手坎暗提或桌上扫/臭扫补提，不允许破提作顺子胡
  const allowRegularSolve = !(isSelfDraw && (hasHandKanOfTarget || saoMeldIdx !== -1));
  if (allowRegularSolve) {
    const mergedTiles = [...hand, candidateTileId];
    const mergedCounts = [...handCounts];
    mergedCounts[targetCode]++;
    const decomps = solveHandDecompositions(mergedCounts, tiPaoCount >= 1);

    for (const d of decomps) {
      let baseKind: HuType = 'PING_HU';
      let formedTripletType: 'PENG' | 'SAO' | null = null;

      // 第四张用于顺子或绞牌时没有形成跑，按平胡计分。
      if (handCounts[targetCode] === 2) {
        // 检查拆分中是否把 targetCode 作为刻子（碰胡/偎胡/碰三大胡/偎三大胡/碰四清胡/偎四清胡）
        const usedAsTriplet = d.handMelds.some(
          (g) => g.kind === 'KAN' && g.codes[0] === targetCode,
        );
        if (isSelfDraw && !usedAsTriplet) continue;
        if (usedAsTriplet) {
          formedTripletType = isSelfDraw ? 'SAO' : 'PENG';
          if (existingEffectiveGroups === 2) {
            baseKind = isSelfDraw ? 'SAO_SAN_DA_HU' : 'PENG_SAN_DA_HU';
          } else if (existingEffectiveGroups === 3) {
            baseKind = isSelfDraw ? 'SAO_SI_QING_HU' : 'PENG_SI_QING_HU';
          } else {
            baseKind = isSelfDraw ? 'SAO_HU' : 'PENG_HU';
          }
        }
      }

      const handMelds = materializeHandMelds(
        mergedTiles,
        d,
        formedTripletType ? targetCode : null,
        formedTripletType,
      );
      const allMelds = [...tableMelds.map((m) => ({ ...m, tiles: [...m.tiles] })), ...handMelds];
      const primaryHuType = determinePrimaryHuType({
        baseKind,
        allMelds,
        formedFourMeldType: null,
        nextTiPao: tiPaoCount,
        isSiQingAlarmed,
        isSiQingUnalarmed,
        isDealerFirstDiscardDiHu: params.isDealerFirstDiscardDiHu,
        enableWuFu,
        autoWinSpecialHand,
      });

      candidates.push({
        primaryHuType,
        formedFourMeldType: null,
        formedFourMeldCode: null,
        upgradedMeldIndex: null,
        packagePaySeat: null,
        formedTripletType,
        decomposition: d,
        finalMelds: allMelds,
        winTileId: candidateTileId,
      });
    }
  }

  return candidates;
}

function determinePrimaryHuType(params: {
  baseKind: HuType;
  allMelds: readonly Meld[];
  formedFourMeldType: 'TI' | 'PAO' | null;
  nextTiPao: number;
  isSiQingAlarmed: boolean;
  isSiQingUnalarmed: boolean;
  isOpeningTianHu?: boolean;
  isDealerFirstDiscardDiHu?: boolean;
  enableWuFu: boolean;
  autoWinSpecialHand: boolean;
}): HuType {
  const {
    baseKind,
    allMelds,
    formedFourMeldType,
    nextTiPao,
    isSiQingAlarmed,
    isSiQingUnalarmed,
    enableWuFu,
    autoWinSpecialHand,
  } = params;

  const fullGroups = allMelds.filter((m) => m.tiles.length >= 3);
  const hasAnyChi = fullGroups.some((m) => m.type === 'CHI');

  // 报警后，最后一对成碰或偎才是五福。原门子升级按跑胡或提胡算。
  if (enableWuFu && isSiQingAlarmed && (baseKind === 'PENG_HU' || baseKind === 'SAO_HU') && !hasAnyChi) {
    return 'WU_FU';
  }

  // 3. 双龙（40倍/人）：出现两个 4 张一样的牌直接结束
  if (autoWinSpecialHand && formedFourMeldType !== null && nextTiPao >= 2) {
    return 'SHUANG_LONG';
  }

  // 4. 天胡（20倍/人）
  if (params.isOpeningTianHu) return 'TIAN_HU';

  // 四清剩一对未报警，胡牌算平胡。
  if (enableWuFu && isSiQingUnalarmed) {
    return 'PING_HU';
  }

  if (params.isDealerFirstDiscardDiHu) return 'DI_HU';

  return baseKind;
}
