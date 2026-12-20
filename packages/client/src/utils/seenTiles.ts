import type { SeatVM, TileVM } from '../types/viewModel';

export interface SeenTileEntry {
  code: number;
  seen: number;
  remaining: number;
}

export interface PublicSeenGroups {
  small: SeenTileEntry[];
  big: SeenTileEntry[];
}

export interface SeenTilesInput {
  mySeat: number;
  myHand: TileVM[];
  seats: Pick<SeatVM, 'seatIndex' | 'melds' | 'discards'>[];
  spotlightTile?: TileVM | { tile: TileVM } | null;
}

function tileCode(tile: TileVM): number {
  return tile.isBig ? tile.value + 10 : tile.value;
}

function isReadableTile(tile: TileVM | null | undefined): tile is TileVM {
  return Boolean(tile && tile.id >= 0 && tile.code !== 'HIDDEN' && !tile.faceDown);
}

function isKnownTile(tile: TileVM | null | undefined): tile is TileVM {
  return Boolean(tile && tile.id >= 0 && tile.code !== 'HIDDEN');
}

/**
 * Builds the information-drawer seen-tile counters without exposing opponent
 * fully-hidden KAN or SAO faces. Exposed TI and CHOU_SAO keep their complete
 * public group size while deriving the code only from the visible tile.
 */
export function buildPublicSeenGroups(input: SeenTilesInput): PublicSeenGroups {
  const counts = new Map<number, number>();
  const seenIds = new Set<number>();

  const addTile = (tile: TileVM | null | undefined) => {
    if (!isReadableTile(tile) || seenIds.has(tile.id)) return;
    seenIds.add(tile.id);
    const code = tileCode(tile);
    counts.set(code, Math.min(4, (counts.get(code) || 0) + 1));
  };
  const addKnownTile = (tile: TileVM | null | undefined) => {
    if (!isKnownTile(tile) || seenIds.has(tile.id)) return;
    seenIds.add(tile.id);
    const code = tileCode(tile);
    counts.set(code, Math.min(4, (counts.get(code) || 0) + 1));
  };

  input.myHand.forEach(addTile);
  input.seats.forEach((seat) => {
    seat.discards.forEach(addTile);
    const isSelf = seat.seatIndex === input.mySeat;
    seat.melds.forEach((meld) => {
      if (isSelf) {
        meld.tiles.forEach((tile) => addKnownTile(tile));
        return;
      }

      const visibleTiles = meld.tiles.filter(isReadableTile);
      if (visibleTiles.length === 0) return;
      const meldSize = meld.tiles.length;

      // 吃、碰、跑以及任何全明门子逐张计牌。不同牌码的顺子、二七十、绞牌
      // 不能把整组数量错误累加到第一张牌上，同时每一张物理 tile.id 都要去重。
      if (meld.type === 'chi' || meld.tiles.every(isReadableTile)) {
        visibleTiles.forEach(addTile);
        return;
      }

      // 对手全暗坎/暗偎严格不读取牌面。部分暗牌只允许提、臭偎/混合扫
      // 按公开明牌的 code 补齐整组数量，并登记所有可见 tile.id。
      if (meld.type === 'kan' || (meld.type !== 'ti' && meld.type !== 'wei' && meld.type !== 'sao')) {
        return;
      }

      const groupSize = Math.min(4, meldSize);
      const code = tileCode(visibleTiles[0]);
      let addedVisibleId = false;
      visibleTiles.forEach((tile) => {
        if (!seenIds.has(tile.id)) {
          seenIds.add(tile.id);
          addedVisibleId = true;
        }
      });
      if (!addedVisibleId) return;
      counts.set(code, Math.min(4, (counts.get(code) || 0) + groupSize));
    });
  });

  const spotlight = input.spotlightTile && 'tile' in input.spotlightTile
    ? input.spotlightTile.tile
    : input.spotlightTile;
  if (spotlight) addTile(spotlight);

  const makeGroup = (big: boolean): SeenTileEntry[] => Array.from({ length: 10 }, (_, index) => {
    const code = big ? index + 11 : index + 1;
    const seen = Math.min(4, counts.get(code) || 0);
    return { code, seen, remaining: Math.max(0, 4 - seen) };
  });

  return { small: makeGroup(false), big: makeGroup(true) };
}
