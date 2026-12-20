import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPublicSeenGroups } from './seenTiles';
import type { SeenTilesInput } from './seenTiles';
import type { MeldVM, TileVM } from '../types/viewModel';

const tile = (id: number, value: number, isBig = false, extra: Partial<TileVM> = {}): TileVM => ({ id, value, isBig, ...extra });
const meld = (type: MeldVM['type'], tiles: TileVM[], faceDown = false): MeldVM => ({ type, tiles, faceDown });
const emptySeat = (seatIndex: number) => ({ seatIndex, melds: [] as MeldVM[], discards: [] as TileVM[] });
const seen = (groups: ReturnType<typeof buildPublicSeenGroups>, code: number) => (code > 10 ? groups.big[code - 11] : groups.small[code - 1]);

const base = (): SeenTilesInput => ({
  mySeat: 0,
  myHand: [],
  seats: [emptySeat(0), emptySeat(1), emptySeat(2), emptySeat(3)],
  spotlightTile: null,
});

test('opponent TI with three hidden and one visible counts all four', () => {
  const input = base();
  input.seats[1].melds = [meld('ti', [tile(-1, 5, false, { faceDown: true }), tile(-2, 5, false, { faceDown: true }), tile(-3, 5, false, { faceDown: true }), tile(41, 5)])];
  assert.deepEqual(seen(buildPublicSeenGroups(input), 5), { code: 5, seen: 4, remaining: 0 });
});

test('opponent CHOU_SAO with two hidden and one visible counts three', () => {
  const input = base();
  input.seats[1].melds = [meld('wei', [tile(-1, 7, false, { faceDown: true }), tile(-2, 7, false, { faceDown: true }), tile(42, 7)])];
  assert.deepEqual(seen(buildPublicSeenGroups(input), 7), { code: 7, seen: 3, remaining: 1 });
});

test('fully hidden opponent KAN and SAO reveal nothing', () => {
  const input = base();
  input.seats[1].melds = [
    meld('kan', [tile(-1, 2, false, { faceDown: true }), tile(-2, 2, false, { faceDown: true }), tile(-3, 2, false, { faceDown: true })], true),
    meld('sao', [tile(-4, 9, false, { faceDown: true }), tile(-5, 9, false, { faceDown: true }), tile(-6, 9, false, { faceDown: true })], true),
  ];
  assert.equal(seen(buildPublicSeenGroups(input), 2).seen, 0);
  assert.equal(seen(buildPublicSeenGroups(input), 9).seen, 0);
});

test('spotlight tile is deduped by id and counts once', () => {
  const input = base();
  const spotlight = tile(80, 3);
  input.myHand = [spotlight];
  input.spotlightTile = spotlight;
  input.seats[1].discards = [spotlight];
  assert.deepEqual(seen(buildPublicSeenGroups(input), 3), { code: 3, seen: 1, remaining: 3 });
});

test('seen count is capped at four', () => {
  const input = base();
  input.seats[1].discards = [tile(1, 4), tile(2, 4), tile(3, 4), tile(4, 4), tile(5, 4)];
  assert.deepEqual(seen(buildPublicSeenGroups(input), 4), { code: 4, seen: 4, remaining: 0 });
});

test('opponent CHI sequence counts each public tile code separately', () => {
  const input = base();
  input.seats[1].melds = [meld('chi', [tile(100, 1), tile(101, 2), tile(102, 3)])];
  const groups = buildPublicSeenGroups(input);
  assert.equal(seen(groups, 1).seen, 1);
  assert.equal(seen(groups, 2).seen, 1);
  assert.equal(seen(groups, 3).seen, 1);
});

test('opponent CHI 2710 and mixed-size 绞牌 count their real codes', () => {
  const input = base();
  input.seats[1].melds = [
    meld('chi', [tile(110, 2), tile(111, 7), tile(112, 10)]),
    meld('chi', [tile(120, 5), tile(121, 5), tile(122, 5, true)]),
  ];
  const groups = buildPublicSeenGroups(input);
  assert.equal(seen(groups, 2).seen, 1);
  assert.equal(seen(groups, 7).seen, 1);
  assert.equal(seen(groups, 10).seen, 1);
  assert.equal(seen(groups, 5).seen, 2);
  assert.equal(seen(groups, 15).seen, 1);
});

test('opponent PENG and PAO count every public tile id exactly once', () => {
  const input = base();
  const peng = [tile(130, 6), tile(131, 6), tile(132, 6)];
  const pao = [tile(140, 8), tile(141, 8), tile(142, 8), tile(143, 8)];
  input.seats[1].melds = [meld('peng', peng), meld('pao', pao)];
  input.seats[2].discards = [peng[0], pao[0]];
  const groups = buildPublicSeenGroups(input);
  assert.equal(seen(groups, 6).seen, 3);
  assert.equal(seen(groups, 8).seen, 4);
});
