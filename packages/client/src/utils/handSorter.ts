// Traditional Hunan Zipai column organizer (up to 10 vertical columns, max 4 cards per column)

export interface SortableTile {
  id: number;
  value: number; // 1..10
  isBig: boolean;
}

function kindKey(t: SortableTile): number {
  return (t.isBig ? 10 : 0) + t.value; // 1..20
}

/**
 * Organizes Zipai hand into traditional vertical columns (max 10 columns, up to 4 cards per column):
 * 1. Quads (4 of a kind)
 * 2. Triplets (3 of a kind)
 * 3. Pairs (2 of a kind)
 * 4. 2-7-10 red sets (same case)
 * 5. Straight sequences (1-2-3, etc., same case)
 * 6. Same-value mixed (e.g. 大二 + 小二)
 * 7. Remaining singletons paired cleanly if columns exceed 10
 */
export function sortZipaiIntoColumns<T extends SortableTile>(tiles: T[], maxColumns = 10): T[][] {
  const columns: T[][] = [];
  const byKind = new Map<number, T[]>();

  for (const t of tiles) {
    const k = kindKey(t);
    const arr = byKind.get(k) || [];
    arr.push(t);
    byKind.set(k, arr);
  }

  // Sort keys: small 1..10 then big 1..10
  const keys = Array.from(byKind.keys()).sort((a, b) => a - b);

  // 1. Quads & Triplets (locked strong columns)
  for (const k of keys) {
    const arr = byKind.get(k)!;
    if (arr.length >= 3) {
      columns.push(arr.splice(0, arr.length));
    }
  }

  // 2. Pairs
  for (const k of keys) {
    const arr = byKind.get(k)!;
    if (arr.length === 2) {
      columns.push(arr.splice(0, 2));
    }
  }

  // Helper to pop one tile of a specific kind
  const hasOne = (isBig: boolean, value: number) => {
    const arr = byKind.get((isBig ? 10 : 0) + value);
    return arr && arr.length > 0;
  };
  const popOne = (isBig: boolean, value: number): T => {
    return byKind.get((isBig ? 10 : 0) + value)!.shift()!;
  };

  // 3. Extract 2-7-10 (二七十 / 贰柒拾) sets
  for (const isBig of [false, true]) {
    while (hasOne(isBig, 2) && hasOne(isBig, 7) && hasOne(isBig, 10)) {
      columns.push([popOne(isBig, 2), popOne(isBig, 7), popOne(isBig, 10)]);
    }
  }

  // 4. Extract 1-2-3 and other consecutive runs of 3
  for (const isBig of [false, true]) {
    for (let v = 1; v <= 8; v++) {
      while (hasOne(isBig, v) && hasOne(isBig, v + 1) && hasOne(isBig, v + 2)) {
        columns.push([popOne(isBig, v), popOne(isBig, v + 1), popOne(isBig, v + 2)]);
      }
    }
  }

  // 5. Same-value mixed (小 + 大)
  for (let v = 1; v <= 10; v++) {
    while (hasOne(false, v) && hasOne(true, v)) {
      columns.push([popOne(false, v), popOne(true, v)]);
    }
  }

  // 6. Remaining loose tiles: group adjacent same-case pairs or singles
  const loose: T[] = [];
  for (const k of keys) {
    const arr = byKind.get(k)!;
    while (arr.length > 0) loose.push(arr.shift()!);
  }

  // Try pairing adjacent same-case values (e.g. 4 & 5)
  const used = new Array(loose.length).fill(false);
  for (let i = 0; i < loose.length; i++) {
    if (used[i]) continue;
    let paired = false;
    for (let j = i + 1; j < loose.length; j++) {
      if (used[j]) continue;
      if (loose[i].isBig === loose[j].isBig && Math.abs(loose[i].value - loose[j].value) <= 2) {
        columns.push([loose[i], loose[j]]);
        used[i] = true;
        used[j] = true;
        paired = true;
        break;
      }
    }
    if (!paired) {
      columns.push([loose[i]]);
      used[i] = true;
    }
  }

  // 7. Compact if > maxColumns by merging single-tile columns into <3-tile columns
  while (columns.length > maxColumns) {
    const singleIdx = columns.findIndex((c) => c.length === 1);
    const targetIdx = columns.findIndex((c, idx) => idx !== singleIdx && c.length < 3);
    if (singleIdx !== -1 && targetIdx !== -1) {
      columns[targetIdx].push(...columns[singleIdx]);
      columns.splice(singleIdx, 1);
    } else {
      // Fallback: merge last two smallest columns
      columns.sort((a, b) => a.length - b.length);
      const a = columns.shift()!;
      columns[0].push(...a);
    }
  }

  // Order columns nicely: higher value / small-to-big visually balanced
  columns.sort((a, b) => {
    const aKind = kindKey(a[0]);
    const bKind = kindKey(b[0]);
    return aKind - bKind;
  });

  return columns;
}

/** Reconcile manual column arrangement when hand changes (keeps player's column tweaks where possible) */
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

  // Any newly drawn tiles not in previous columns
  const extras = newHand.filter((t) => !placedIds.has(t.id));
  for (const extra of extras) {
    // Try placing in an existing column with same kind if <4 cards
    const sameCol = kept.find(
      (c) => c.length < 4 && c[0].value === extra.value && c[0].isBig === extra.isBig,
    );
    if (sameCol) {
      sameCol.push(extra);
    } else if (kept.length < maxColumns) {
      kept.push([extra]);
    } else {
      const shortest = kept.reduce((best, c) => (c.length < best.length ? c : best), kept[0]);
      shortest.push(extra);
    }
  }

  return kept;
}

/**
 * Pure face-order sort (按牌面整理): groups strictly by tile kind (small 一~十 then big 壹~拾),
 * merging adjacent singles when columns exceed maxColumns.
 */
export function sortZipaiByFace<T extends SortableTile>(tiles: T[], maxColumns = 10): T[][] {
  const byKind = new Map<number, T[]>();
  for (const t of tiles) {
    const k = kindKey(t);
    const arr = byKind.get(k) || [];
    arr.push(t);
    byKind.set(k, arr);
  }
  const cols: T[][] = Array.from(byKind.keys())
    .sort((a, b) => a - b)
    .map((k) => byKind.get(k)!);

  while (cols.length > maxColumns) {
    const idx = cols.findIndex((c) => c.length === 1);
    const target = cols.findIndex((c, i) => i !== idx && c.length < 3);
    if (idx !== -1 && target !== -1) {
      cols[target].push(...cols[idx]);
      cols.splice(idx, 1);
    } else {
      cols.sort((a, b) => a.length - b.length);
      const a = cols.shift()!;
      cols[0].push(...a);
    }
  }

  return cols.sort((a, b) => kindKey(a[0]) - kindKey(b[0]));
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
