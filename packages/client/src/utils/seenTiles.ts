import type { MeldVM, SeatVM, TileVM } from '../types/viewModel';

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

const EXPOSED_MELDS = new Set<MeldVM['type']>(['ti', 'pao', 'peng', 'chi', 'wei']);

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

      const visibleTile = meld.tiles.find(isReadableTile);
      if (!visibleTile) return;
      if (meld.type === 'kan' || meld.type === 'sao') {
        // Opponent KAN and fully-hidden SAO have no readable public face.
        // A mixed SAO is treated as the public CHOU_SAO representation.
        if (meld.type === 'kan') return;
      } else if (!EXPOSED_MELDS.has(meld.type)) {
        return;
      }

      const groupSize = Math.min(4, meld.tiles.length);
      const code = tileCode(visibleTile);
      if (seenIds.has(visibleTile.id)) return;
      seenIds.add(visibleTile.id);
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
