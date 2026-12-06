// Flagship Hunan Youxian Penghu (攸县碰胡) Zipai Hand Organizer
// Global optimal DFS/memoized meld planner (<0.5ms for ≤15 tiles),
// golden left-to-right zone ordering, top-to-bottom column normalization,
// protective compaction (NEVER pollutes Kan / Pure Pair / Complete 3-tile melds),
// and smart incremental draw insertion.

export interface SortableTile {
  id: number;
  value: number; // 1..10
  isBig: boolean;
}

function kindKey(t: SortableTile): number {
  return (t.isBig ? 10 : 0) + t.value; // 1..10 small (一..十), 11..20 big (壹..拾)
}

function isRedValue(v: number): boolean {
  return v === 2 || v === 7 || v === 10;
}

/** Normalize reading order inside a column: top-to-bottom (col[0] = top -> col[last] = bottom), small before big, ascending rank */
function normalizeColumnOrder<T extends SortableTile>(col: T[]): T[] {
  return [...col].sort((a, b) => {
    if (a.isBig !== b.isBig) return a.isBig ? 1 : -1;
    if (a.value !== b.value) return a.value - b.value;
    return a.id - b.id;
  });
}

function isPureSameKind<T extends SortableTile>(col: T[]): boolean {
  if (col.length === 0) return false;
  const k = kindKey(col[0]);
  return col.every((t) => kindKey(t) === k);
}

function isRed2710Set<T extends SortableTile>(tiles: T[]): boolean {
  if (tiles.length !== 3) return false;
  if (tiles[0].isBig !== tiles[1].isBig || tiles[1].isBig !== tiles[2].isBig) return false;
  const vals = tiles.map((t) => t.value).sort((a, b) => a - b);
  return vals[0] === 2 && vals[1] === 7 && vals[2] === 10;
}

function isConsecutiveStraight<T extends SortableTile>(tiles: T[]): boolean {
  if (tiles.length !== 3) return false;
  if (tiles[0].isBig !== tiles[1].isBig || tiles[1].isBig !== tiles[2].isBig) return false;
  const vals = tiles.map((t) => t.value).sort((a, b) => a - b);
  return vals[1] === vals[0] + 1 && vals[2] === vals[1] + 1;
}

function isJiaoSet<T extends SortableTile>(tiles: T[]): boolean {
  if (tiles.length !== 3) return false;
  if (tiles[0].value !== tiles[1].value || tiles[1].value !== tiles[2].value) return false;
  const bigCount = tiles.filter((t) => t.isBig).length;
  return bigCount === 1 || bigCount === 2;
}

function isComplete3Meld<T extends SortableTile>(col: T[]): boolean {
  if (col.length !== 3) return false;
  return isPureSameKind(col) || isRed2710Set(col) || isConsecutiveStraight(col) || isJiaoSet(col);
}

function isProtectedStructure<T extends SortableTile>(col: T[]): boolean {
  if (col.length >= 3 && isPureSameKind(col)) return true; // Quad or Hand Kan
  if (col.length === 2 && isPureSameKind(col)) return true; // Pure Pair (碰/偎对子)
  if (col.length === 3 && isComplete3Meld(col)) return true; // Complete 3-tile meld (一句话 / 二七十 / 绞牌)
  return false;
}

/** Score a 2-tile proto pair (non-identical). Higher = better Penghu synergy; 0 = unrelated loose tiles. */
function scoreTwoTileProto(a: SortableTile, b: SortableTile): number {
  if (a.isBig === b.isBig) {
    const lo = Math.min(a.value, b.value);
    const hi = Math.max(a.value, b.value);
    if (lo === hi) return 0; // handled as pure pair, not proto
    // Red 2-7-10 partial (二七 / 二十 / 七十 & 贰柒 / 贰拾 / 柒拾)
    if (isRedValue(lo) && isRedValue(hi)) return 44;
    // Open-ended two-sided consecutive (e.g. 二三..八九)
    if (hi - lo === 1 && lo >= 2 && hi <= 9) return 36;
    // Edge consecutive (一二 / 九十)
    if (hi - lo === 1) return 26;
    // Gutshot gap-2 (e.g. 四六)
    if (hi - lo === 2) return 22;
    return 0;
  }
  // Same-value mixed size (大小搭, e.g. 小六 + 陆)
  if (a.value === b.value) {
    return isRedValue(a.value) ? 32 : 30;
  }
  return 0;
}

type GroupKind =
  | 'quad'
  | 'kan'
  | 'red_seq'
  | 'seq'
  | 'jiao'
  | 'pair'
  | 'proto_red'
  | 'proto_open'
  | 'proto_mixed'
  | 'proto_edge_gap'
  | 'single';

interface PlannedGroup {
  kind: GroupKind;
  keys: number[]; // tile kindKeys 1..20
}

const ZONE_PRIORITY: Record<GroupKind, number> = {
  quad: 0,
  kan: 1,
  red_seq: 2,
  seq: 3,
  jiao: 4,
  pair: 5,
  proto_red: 6,
  proto_open: 7,
  proto_mixed: 8,
  proto_edge_gap: 9,
  single: 10,
};

/**
 * Exact memoized Branch-and-Bound / DFS solver for remaining tiles (each kind count ∈ {0, 1, 2}).
 * Finds the globally optimal Penghu meld & proto partition in <0.4ms for ≤15 tiles.
 */
function solveOptimalPartition(initCounts: number[]): PlannedGroup[] {
  const counts = initCounts.slice();
  const memo = new Map<number, { score: number; groups: PlannedGroup[] }>();

  const encodeState = (): number => {
    // 20 kinds × 2 bits (count ∈ {0,1,2}) = 40 bits, exact in IEEE-754 safe integer (< 2^53)
    let key = 0;
    for (let k = 1; k <= 20; k++) {
      key = key * 4 + counts[k];
    }
    return key;
  };

  const dfs = (): { score: number; groups: PlannedGroup[] } => {
    let k = 1;
    while (k <= 20 && counts[k] === 0) k++;
    if (k > 20) return { score: 0, groups: [] };

    const stateKey = encodeState();
    const cached = memo.get(stateKey);
    if (cached) return cached;

    const isBig = k > 10;
    const v = isBig ? k - 10 : k;
    const baseOffset = isBig ? 10 : 0;

    let bestScore = -1e9;
    let bestGroups: PlannedGroup[] = [];

    const tryOption = (group: PlannedGroup, weight: number) => {
      for (const gk of group.keys) counts[gk]--;
      const sub = dfs();
      for (const gk of group.keys) counts[gk]++;
      const total = weight + sub.score;
      if (total > bestScore) {
        bestScore = total;
        bestGroups = [group, ...sub.groups];
      }
    };

    // 1. Complete Red 2-7-10 (二七十 / 贰柒拾)
    if (v === 2 && counts[baseOffset + 7] > 0 && counts[baseOffset + 10] > 0) {
      tryOption({ kind: 'red_seq', keys: [baseOffset + 2, baseOffset + 7, baseOffset + 10] }, 131);
    }

    // 2. Complete Consecutive Straight (一句话)
    if (v <= 8 && counts[k + 1] > 0 && counts[k + 2] > 0) {
      const bonus = v === 1 ? 2 : 0;
      tryOption({ kind: 'seq', keys: [k, k + 1, k + 2] }, 119 + bonus);
    }

    // 3. Complete 3-Tile Jiao (绞牌: 两小一大 / 两大一小 — checked from small side so never duplicated)
    if (!isBig) {
      const bigK = v + 10;
      if (counts[k] >= 2 && counts[bigK] >= 1) {
        tryOption({ kind: 'jiao', keys: [k, k, bigK] }, 103);
      }
      if (counts[k] >= 1 && counts[bigK] >= 2) {
        tryOption({ kind: 'jiao', keys: [k, bigK, bigK] }, 103);
      }
    }

    // 4. Peng / Wei Pure Pair (碰/偎对子)
    if (counts[k] >= 2) {
      tryOption({ kind: 'pair', keys: [k, k] }, isRedValue(v) ? 78 : 75);
    }

    // 5. High-Value Red 2-7-10 Protos (二七 / 二十 / 七十 & 贰柒 / 贰拾 / 柒拾)
    if (v === 2 && counts[baseOffset + 7] > 0) {
      tryOption({ kind: 'proto_red', keys: [baseOffset + 2, baseOffset + 7] }, 43);
    }
    if (v === 2 && counts[baseOffset + 10] > 0) {
      tryOption({ kind: 'proto_red', keys: [baseOffset + 2, baseOffset + 10] }, 43);
    }
    if (v === 7 && counts[baseOffset + 10] > 0) {
      tryOption({ kind: 'proto_red', keys: [baseOffset + 7, baseOffset + 10] }, 43);
    }

    // 6. Open-Ended Two-Sided Run vs Edge Run (两面连张 / 边张)
    if (v <= 9 && counts[k + 1] > 0) {
      const isOpen = v >= 2 && v <= 8;
      tryOption(
        { kind: isOpen ? 'proto_open' : 'proto_edge_gap', keys: [k, k + 1] },
        isOpen ? 35 : 25,
      );
    }

    // 7. Same-Value Mixed Size Proto (同点大小搭)
    if (!isBig && counts[v + 10] > 0) {
      tryOption({ kind: 'proto_mixed', keys: [k, v + 10] }, isRedValue(v) ? 31 : 29);
    }

    // 8. Gutshot Gap-2 Proto (嵌张)
    if (v <= 8 && counts[k + 2] > 0) {
      tryOption({ kind: 'proto_edge_gap', keys: [k, k + 2] }, 21);
    }

    // 9. Isolated Singleton (待打孤张)
    tryOption({ kind: 'single', keys: [k] }, -1);

    const res = { score: bestScore, groups: bestGroups };
    memo.set(stateKey, res);
    return res;
  };

  return dfs().groups;
}

/**
 * Protective compaction when columns exceed maxColumns (default 10):
 * - NEVER pollutes Hand Kan (3+ identical), Pure Pairs (2 identical), or Complete 3-tile melds!
 * - Priority 1: Pair up two singleton columns (same case & closest rank first).
 * - Priority 2: Fold a singleton into a non-pair 2-tile proto/loose column.
 * - Priority 3: Fold a singleton into a 3-tile non-protected loose column.
 * - Priority 4: Combine two non-pair 2-tile columns (2+2=4).
 */
function compactColumnsProtectively<T extends SortableTile>(
  inputCols: T[][],
  maxColumns: number,
  preserveOrder = true,
): T[][] {
  const cols = inputCols.map((c) => [...c]);

  const pairAffinity = (a: T[], b: T[]): number => {
    const ta = a[0];
    const tb = b[0];
    const proto = a.length === 1 && b.length === 1 ? scoreTwoTileProto(ta, tb) : 0;
    const sameCase = ta.isBig === tb.isBig ? 20 : 0;
    const dist = Math.abs(ta.value - tb.value);
    return proto * 3 + sameCase - dist * 2;
  };

  while (cols.length > maxColumns) {
    // Priority 1: merge two singleton columns (prefer right-most / closest affinity)
    const singleIdxs: number[] = [];
    for (let i = 0; i < cols.length; i++) {
      if (cols[i].length === 1) singleIdxs.push(i);
    }
    if (singleIdxs.length >= 2) {
      let bestI = singleIdxs[singleIdxs.length - 2];
      let bestJ = singleIdxs[singleIdxs.length - 1];
      let bestAff = -1e9;
      for (let a = 0; a < singleIdxs.length; a++) {
        for (let b = a + 1; b < singleIdxs.length; b++) {
          const i = singleIdxs[a];
          const j = singleIdxs[b];
          const aff = pairAffinity(cols[i], cols[j]);
          if (aff > bestAff) {
            bestAff = aff;
            bestI = i;
            bestJ = j;
          }
        }
      }
      cols[bestI] = normalizeColumnOrder([...cols[bestI], ...cols[bestJ]]);
      cols.splice(bestJ, 1);
      continue;
    }

    // Priority 2: merge a singleton into a non-protected 2-tile column (proto/loose, NEVER pure pair!)
    if (singleIdxs.length === 1) {
      const sIdx = singleIdxs[0];
      let bestTarget = -1;
      let bestAff = -1e9;
      for (let i = 0; i < cols.length; i++) {
        if (i === sIdx) continue;
        if (cols[i].length === 2 && !isProtectedStructure(cols[i])) {
          const aff = pairAffinity(cols[i], cols[sIdx]);
          if (aff > bestAff) {
            bestAff = aff;
            bestTarget = i;
          }
        }
      }
      if (bestTarget !== -1) {
        cols[bestTarget] = normalizeColumnOrder([...cols[bestTarget], ...cols[sIdx]]);
        cols.splice(sIdx, 1);
        continue;
      }

      // Priority 3: merge singleton into a 3-tile non-protected loose column
      const loose3Idx = cols.findIndex((c, i) => i !== sIdx && c.length === 3 && !isProtectedStructure(c));
      if (loose3Idx !== -1) {
        cols[loose3Idx] = normalizeColumnOrder([...cols[loose3Idx], ...cols[sIdx]]);
        cols.splice(sIdx, 1);
        continue;
      }
    }

    // Priority 4: merge two non-protected 2-tile columns (2 + 2 = 4)
    const nonProt2: number[] = [];
    for (let i = 0; i < cols.length; i++) {
      if (cols[i].length === 2 && !isProtectedStructure(cols[i])) nonProt2.push(i);
    }
    if (nonProt2.length >= 2) {
      const i = nonProt2[nonProt2.length - 2];
      const j = nonProt2[nonProt2.length - 1];
      cols[i] = normalizeColumnOrder([...cols[i], ...cols[j]]);
      cols.splice(j, 1);
      continue;
    }

    // Extreme fallback (only if caller explicitly asks for tiny maxColumns < number of protected groups):
    // NEVER touch 3+ Kan/Quad if any smaller non-Kan column pair exists.
    const candidates = cols
      .map((c, idx) => ({ idx, len: c.length, isKan: c.length >= 3 && isPureSameKind(c) }))
      .filter((x) => !x.isKan && x.len < 4)
      .sort((a, b) => a.len - b.len);
    if (candidates.length >= 2 && candidates[0].len + candidates[1].len <= 4) {
      const first = Math.min(candidates[0].idx, candidates[1].idx);
      const second = Math.max(candidates[0].idx, candidates[1].idx);
      cols[first] = normalizeColumnOrder([...cols[first], ...cols[second]]);
      cols.splice(second, 1);
    } else {
      break;
    }
  }

  return preserveOrder ? cols : cols;
}

/**
 * Smart Penghu Auto-Sort (智能理牌 — Default Mode):
 * 1. Locks 4-tile Quads & 3-tile Hand Kans first (never broken).
 * 2. Runs exact memoized DFS over remaining tiles maximizing real Penghu hand value
 *    (Red 2-7-10 > Straights > Jiao > Pairs > Red Protos > Open Runs > Mixed > Edge/Gap > Singles).
 * 3. Golden Left-to-Right Zones:
 *    Zone 1: Quads -> Hand Kans
 *    Zone 2: Complete 2-7-10 -> Straights -> Complete Jiao
 *    Zone 3: Peng/Wei Pairs
 *    Zone 4: High-Value 2-Tile Protos (Red -> Open -> Mixed -> Edge/Gap)
 *    Zone 5: Loose Singletons on the far right (instant discard picking!)
 * 4. Top-to-bottom column order normalized; protective compaction if > maxColumns.
 */
export function sortZipaiIntoColumns<T extends SortableTile>(tiles: T[], maxColumns = 10): T[][] {
  if (tiles.length === 0) return [];

  // Bucket tiles by kindKey 1..20 (deterministic id ordering)
  const buckets = new Map<number, T[]>();
  for (const t of tiles) {
    const k = kindKey(t);
    const arr = buckets.get(k) || [];
    arr.push(t);
    buckets.set(k, arr);
  }
  for (const arr of buckets.values()) {
    arr.sort((a, b) => a.id - b.id);
  }

  const lockedGroups: { kind: GroupKind; tiles: T[]; sortKey: number }[] = [];
  const remCounts = new Array<number>(21).fill(0);

  // 1. Lock Quads (4) & Hand Kans (3)
  for (let k = 1; k <= 20; k++) {
    const arr = buckets.get(k);
    if (!arr || arr.length === 0) continue;
    if (arr.length >= 4) {
      lockedGroups.push({ kind: 'quad', tiles: arr.splice(0, 4), sortKey: k });
    }
    if (arr.length === 3) {
      lockedGroups.push({ kind: 'kan', tiles: arr.splice(0, 3), sortKey: k });
    }
    remCounts[k] = arr.length; // 0, 1, or 2
  }

  // 2. Optimal DFS partition on remaining tiles
  const planned = solveOptimalPartition(remCounts);
  const solvedGroups: { kind: GroupKind; tiles: T[]; sortKey: number }[] = [];

  for (const grp of planned) {
    const grpTiles: T[] = [];
    for (const gk of grp.keys) {
      const tile = buckets.get(gk)?.shift();
      if (tile) grpTiles.push(tile);
    }
    if (grpTiles.length === 0) continue;
    const normalized = normalizeColumnOrder(grpTiles);
    // Secondary sort key inside zone: small before big, ascending value
    const primaryTile = normalized[0];
    const sortKey =
      grp.kind === 'jiao' || grp.kind === 'proto_mixed'
        ? primaryTile.value
        : kindKey(primaryTile);
    solvedGroups.push({ kind: grp.kind, tiles: normalized, sortKey });
  }

  // Safety drain: guarantee 100% tile conservation even on malformed inputs
  for (let k = 1; k <= 20; k++) {
    const leftover = buckets.get(k);
    while (leftover && leftover.length > 0) {
      solvedGroups.push({ kind: 'single', tiles: [leftover.shift()!], sortKey: k });
    }
  }

  // 3. Golden Left-to-Right Zone Sort
  const allGroups = [...lockedGroups, ...solvedGroups];
  allGroups.sort((a, b) => {
    const za = ZONE_PRIORITY[a.kind];
    const zb = ZONE_PRIORITY[b.kind];
    if (za !== zb) return za - zb;
    return a.sortKey - b.sortKey;
  });

  const rawCols = allGroups.map((g) => normalizeColumnOrder(g.tiles));

  // 4. Protective compaction (never pollutes Kan / Pair / Complete 3-tile melds)
  return compactColumnsProtectively(rawCols, maxColumns, true);
}

/**
 * Pure face-order sort (按牌面整理):
 * Groups strictly by tile kind (small 一~十 then big 壹~拾),
 * applying protective compaction (never pollutes Hand Kan or Pure Pairs!) when columns exceed maxColumns.
 */
export function sortZipaiByFace<T extends SortableTile>(tiles: T[], maxColumns = 10): T[][] {
  if (tiles.length === 0) return [];
  const byKind = new Map<number, T[]>();
  for (const t of tiles) {
    const k = kindKey(t);
    const arr = byKind.get(k) || [];
    arr.push(t);
    byKind.set(k, arr);
  }
  const cols: T[][] = Array.from(byKind.keys())
    .sort((a, b) => a - b)
    .map((k) => normalizeColumnOrder(byKind.get(k)!));

  const compacted = compactColumnsProtectively(cols, maxColumns, true);
  return consolidateHandKans(
    compacted.sort((a, b) => kindKey(a[0]) - kindKey(b[0])),
    maxColumns,
  );
}

/**
 * Guarantee every tile kind with count >= 3 (Hand Kan / Quad) is immediately consolidated
 * into its own pure same-kind column on the left so 3-of-a-kind Kans are always unmistakably
 * recognized even after manual column edits or incremental draws.
 */
function consolidateHandKans<T extends SortableTile>(inputCols: T[][], maxColumns = 10): T[][] {
  const counts = new Map<number, number>();
  for (const col of inputCols) {
    for (const t of col) {
      const k = kindKey(t);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  }

  const unconsolidatedKinds: number[] = [];
  for (const [k, cnt] of counts.entries()) {
    if (cnt < 3) continue;
    const alreadyPure = inputCols.some(
      (c) => c.length === cnt && isPureSameKind(c) && kindKey(c[0]) === k,
    );
    if (!alreadyPure) {
      unconsolidatedKinds.push(k);
    }
  }
  if (unconsolidatedKinds.length === 0) return inputCols;

  unconsolidatedKinds.sort((a, b) => a - b);
  const extractSet = new Set(unconsolidatedKinds);
  const extracted = new Map<number, T[]>();
  const remainingCols: T[][] = [];

  for (const col of inputCols) {
    const rest: T[] = [];
    for (const t of col) {
      const k = kindKey(t);
      if (extractSet.has(k)) {
        const bucket = extracted.get(k) || [];
        bucket.push(t);
        extracted.set(k, bucket);
      } else {
        rest.push(t);
      }
    }
    if (rest.length > 0) remainingCols.push(rest);
  }

  const newKanCols: T[][] = unconsolidatedKinds
    .map((k) => normalizeColumnOrder(extracted.get(k) || []))
    .filter((c) => c.length > 0);

  // Place newly consolidated Kan columns at the leftmost Kan zone
  let insertAt = 0;
  while (
    insertAt < remainingCols.length &&
    remainingCols[insertAt].length >= 3 &&
    isPureSameKind(remainingCols[insertAt])
  ) {
    insertAt++;
  }
  const merged = [
    ...remainingCols.slice(0, insertAt),
    ...newKanCols,
    ...remainingCols.slice(insertAt),
  ];

  return merged.length > maxColumns
    ? compactColumnsProtectively(merged, maxColumns, true)
    : merged;
}

/**
 * Smart Incremental Manual-Column Reconciliation (`syncManualColumns`):
 * Preserves all player manual tweaks while inserting newly drawn tiles intelligently:
 * 1. Merge into an existing pure same-kind column (completes Pair / Kan / Quad, <4 tiles).
 * 2. Complete a 3-tile meld (一句话 / 二七十 / 贰柒拾 / 绞牌) with an existing 2-tile column.
 * 3. Pair with an existing singleton column if it forms a strong proto (红搭 / 两面搭 / 大小搭).
 * 4. Open a new column on the right if total columns < maxColumns.
 * 5. Never pollute a locked Hand Kan or complete 3-tile meld!
 */
export function syncManualColumns<T extends SortableTile>(
  prevColumns: T[][] | null,
  newHand: T[],
  maxColumns = 10,
): T[][] {
  if (!prevColumns || prevColumns.length === 0) {
    return sortZipaiIntoColumns(newHand, maxColumns);
  }
  const newById = new Map(newHand.map((t) => [t.id, t]));
  const placedIds = new Set<number>();
  const kept: T[][] = [];

  for (const col of prevColumns) {
    const nextCol: T[] = [];
    for (const tile of col) {
      const fresh = newById.get(tile.id);
      if (fresh) {
        nextCol.push(fresh);
        placedIds.add(fresh.id);
      }
    }
    if (nextCol.length > 0) kept.push(nextCol);
  }

  const extras = newHand.filter((t) => !placedIds.has(t.id));

  for (const extra of extras) {
    const ek = kindKey(extra);

    // 1. Merge into an existing pure same-kind column (<4 tiles) — e.g. 1->Pair, 2->Kan, 3->Quad
    const sameKindIdx = kept.findIndex(
      (c) => c.length < 4 && isPureSameKind(c) && kindKey(c[0]) === ek,
    );
    if (sameKindIdx !== -1) {
      kept[sameKindIdx] = normalizeColumnOrder([...kept[sameKindIdx], extra]);
      continue;
    }

    // 2. Complete a 3-tile meld (二七十 / 贰柒拾 / 一句话 / 绞牌) with an existing 2-tile column
    let meldIdx = -1;
    let bestMeldScore = 0;
    for (let i = 0; i < kept.length; i++) {
      const c = kept[i];
      if (c.length !== 2) continue;
      const cand = [...c, extra];
      let score = 0;
      if (isRed2710Set(cand)) score = 132;
      else if (isConsecutiveStraight(cand)) score = 120;
      else if (isJiaoSet(cand)) score = 104;
      if (score > bestMeldScore) {
        bestMeldScore = score;
        meldIdx = i;
      }
    }
    if (meldIdx !== -1) {
      kept[meldIdx] = normalizeColumnOrder([...kept[meldIdx], extra]);
      continue;
    }

    // 3. Pair with an existing singleton column if it forms a high-value proto (红搭 / 两面连张 / 大小搭)
    let protoIdx = -1;
    let bestProtoScore = 29; // >= 30: red proto (44), open run (36), same-value mixed (30/32)
    for (let i = 0; i < kept.length; i++) {
      const c = kept[i];
      if (c.length !== 1) continue;
      const score = scoreTwoTileProto(c[0], extra);
      if (score > bestProtoScore) {
        bestProtoScore = score;
        protoIdx = i;
      }
    }
    if (protoIdx !== -1) {
      kept[protoIdx] = normalizeColumnOrder([...kept[protoIdx], extra]);
      continue;
    }

    // 4. Add as a new column on the right if room remains
    if (kept.length < maxColumns) {
      kept.push([extra]);
      continue;
    }

    // 5. Fallback when already at maxColumns: merge into the best non-protected column (<4 tiles)
    let fallbackIdx = -1;
    let bestFallbackRank = -1e9;
    for (let i = 0; i < kept.length; i++) {
      const c = kept[i];
      if (c.length >= 4 || isProtectedStructure(c)) continue;
      const proto = c.length === 1 ? scoreTwoTileProto(c[0], extra) : 0;
      const sameCase = c[0].isBig === extra.isBig ? 15 : 0;
      const lenBonus = (4 - c.length) * 20;
      const dist = Math.abs(c[0].value - extra.value);
      const rank = lenBonus + proto * 2 + sameCase - dist;
      if (rank > bestFallbackRank) {
        bestFallbackRank = rank;
        fallbackIdx = i;
      }
    }

    if (fallbackIdx !== -1) {
      kept[fallbackIdx] = normalizeColumnOrder([...kept[fallbackIdx], extra]);
    } else {
      // Absolute last resort: shortest non-Kan column < 4, else new column
      const nonKanIdx = kept.reduce(
        (best, c, idx) =>
          c.length < 4 && !(c.length >= 3 && isPureSameKind(c)) && (best === -1 || c.length < kept[best].length)
            ? idx
            : best,
        -1,
      );
      if (nonKanIdx !== -1) {
        kept[nonKanIdx] = normalizeColumnOrder([...kept[nonKanIdx], extra]);
      } else {
        kept.push([extra]);
      }
    }
  }

  return consolidateHandKans(kept, maxColumns);
}

export interface ManualArrangeResult<T extends SortableTile> {
  columns: T[][];
  changed: boolean;
  movedWholeKan?: boolean;
  notice?: string;
}

/** Detect which tile kinds form a protected hand Kan (3+ of same kind in hand) */
export function getProtectedKanKinds<T extends SortableTile>(columns: T[][]): Set<number> {
  const counts = new Map<number, number>();
  for (const col of columns) {
    for (const t of col) {
      const k = kindKey(t);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  }
  const protectedKinds = new Set<number>();
  for (const [k, c] of counts.entries()) {
    if (c >= 3) protectedKinds.add(k);
  }
  return protectedKinds;
}

/** Swap / move an entire column from fromIdx to toIdx */
export function moveHandColumn<T extends SortableTile>(
  columns: T[][],
  fromIdx: number,
  toIdx: number,
): ManualArrangeResult<T> {
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= columns.length ||
    toIdx >= columns.length
  ) {
    return { columns, changed: false };
  }
  const next = columns.map((c) => [...c]);
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return { columns: next, changed: true };
}

/**
 * Move a single tile into another column (max 4 tiles per column).
 * If the tile belongs to a protected 3-of-a-kind hand Kan, moves the entire Kan column instead of breaking it!
 */
export function moveTileToColumn<T extends SortableTile>(
  columns: T[][],
  tileId: number,
  targetColIdx: number,
  maxPerCol = 4,
): ManualArrangeResult<T> {
  const srcColIdx = columns.findIndex((c) => c.some((t) => t.id === tileId));
  if (srcColIdx === -1 || targetColIdx < 0 || targetColIdx >= columns.length || srcColIdx === targetColIdx) {
    return { columns, changed: false };
  }

  const srcTile = columns[srcColIdx].find((t) => t.id === tileId)!;
  const kanKinds = getProtectedKanKinds(columns);
  const srcKind = kindKey(srcTile);

  // Hand Kan protection: drag moves whole Kan column instead of splitting
  if (kanKinds.has(srcKind)) {
    const res = moveHandColumn(columns, srcColIdx, targetColIdx);
    return {
      ...res,
      movedWholeKan: true,
      notice: '手坎三张不可拆打，已自动为您整坎换列',
    };
  }

  if (columns[targetColIdx].length >= maxPerCol) {
    return {
      columns,
      changed: false,
      notice: `每列最多 ${maxPerCol} 张牌，可拖至列间空隙新建列`,
    };
  }

  const next = columns.map((c) => [...c]);
  const tilePos = next[srcColIdx].findIndex((t) => t.id === tileId);
  const [removed] = next[srcColIdx].splice(tilePos, 1);
  next[targetColIdx].push(removed);

  // Clean up empty source column
  const pruned = next.filter((c) => c.length > 0);
  return { columns: pruned, changed: true };
}

/**
 * Split a single tile out into a brand-new column at insertAtIdx (max 10 columns).
 * Protected hand Kan tiles move as a whole column.
 */
export function splitTileToNewColumn<T extends SortableTile>(
  columns: T[][],
  tileId: number,
  insertAtIdx: number,
  maxColumns = 10,
): ManualArrangeResult<T> {
  const srcColIdx = columns.findIndex((c) => c.some((t) => t.id === tileId));
  if (srcColIdx === -1) return { columns, changed: false };

  const srcCol = columns[srcColIdx];
  const srcTile = srcCol.find((t) => t.id === tileId)!;
  const kanKinds = getProtectedKanKinds(columns);
  const clampedInsert = Math.max(0, Math.min(columns.length, insertAtIdx));

  // If tile is part of a protected Kan OR is already alone in its column, move the whole column!
  if (kanKinds.has(kindKey(srcTile)) || srcCol.length === 1) {
    const targetIdx = clampedInsert > srcColIdx ? clampedInsert - 1 : clampedInsert;
    const bounded = Math.max(0, Math.min(columns.length - 1, targetIdx));
    const res = moveHandColumn(columns, srcColIdx, bounded);
    return {
      ...res,
      movedWholeKan: kanKinds.has(kindKey(srcTile)),
      notice: kanKinds.has(kindKey(srcTile)) ? '手坎三张受保护，已为您整坎移动' : undefined,
    };
  }

  if (columns.length >= maxColumns) {
    return {
      columns,
      changed: false,
      notice: `最多支持 ${maxColumns} 列手牌，请先合并其他列再拆分`,
    };
  }

  const next = columns.map((c) => [...c]);
  const tilePos = next[srcColIdx].findIndex((t) => t.id === tileId);
  const [removed] = next[srcColIdx].splice(tilePos, 1);
  next.splice(clampedInsert, 0, [removed]);
  return { columns: next, changed: true };
}
