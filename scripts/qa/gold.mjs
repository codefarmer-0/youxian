import assert from 'node:assert/strict';
import { GOLD_TIER_CONFIGS } from '@youxian/shared';
import { count } from './checks.mjs';

// Each first deal has at least one loss larger than the minimum buy-in after fees.
export const goldCases = [
  { tier: 'BEGINNER', seed: 1001, dealer: 0 },
  { tier: 'INTERMEDIATE', seed: 1322, dealer: 1 },
  { tier: 'ADVANCED', seed: 1218, dealer: 2 },
];

// Only pin the two random draws in the synchronous server deal, after real matchmaking.
function pinDeal(rooms, seed, dealer) {
  const prepare = rooms.prepareMatch;
  rooms.prepareMatch = function (room) {
    const random = Math.random;
    const draws = [(seed + 0.5) / 0x7fffffff, dealer / 4];
    Math.random = () => draws.shift() ?? random();
    try { prepare.call(this, room); } finally { Math.random = random; }
    assert.equal(room.currentRoundSeed, seed);
    assert.equal(room.currentRoundDealerSeat, dealer);
  };
}

function checkSnapshot(room, gold) {
  assert.equal(room.roomId, gold.roomId);
  assert.equal(room.config.roomMode, 'GOLD');
  assert.equal(room.config.goldTier, gold.tier);
  assert.equal(room.config.baseScore, gold.baseScore);
  assert.equal(room.config.totalRounds, 4);
  for (const [seat, account] of gold.accounts.entries()) {
    const player = room.players[seat];
    assert.equal(player.userId, account.userId);
    assert.equal(player.isAi, false);
    assert.equal(player.gold, account.balance);
    assert.deepEqual(player.goldSettlement, {
      serviceFee: gold.serviceFee, roundDelta: account.delta, matchDelta: account.balance - gold.minGold,
    });
  }
}

async function checkAccounts(api, gold) {
  for (const [seat, account] of gold.accounts.entries()) {
    const { user } = await api(seat, '/me');
    assert.equal(user.id, account.userId);
    assert.equal(user.gold, account.balance);
    const entries = (await api(seat, '/ledger')).filter(e => e.currency === 'GOLD').reverse();
    account.ledger = entries;
    assert.deepEqual(entries.map(e => [e.reason, e.delta, e.balanceAfter]), account.expected);
    for (const entry of entries) {
      assert.equal(entry.refId, gold.roomId);
      assert.equal(entry.userId, account.userId);
    }
  }
}

export async function matchGold(log, app, clients, api, { tier, seed, dealer }) {
  const { minGold, baseScore, serviceFee } = GOLD_TIER_CONFIGS[tier];
  const accounts = clients.map(({ userId }) => ({ userId, balance: minGold, delta: 0, expected: [] }));
  const gold = log.gold = { tier, seed, dealer, minGold, baseScore, serviceFee, accounts, rounds: [] };
  const setBalance = app.db.db.prepare('UPDATE users SET gold = ? WHERE id = ?');
  for (const client of clients) setBalance.run(minGold, client.userId);
  pinDeal(app.rooms, seed, dealer);
  async function status(client, expected, size) {
    const message = await client.receive('MATCH_STATUS');
    assert.equal(message.tier, tier);
    assert.equal(message.status, expected);
    assert.equal(message.queueCount, size);
    return message;
  }
  clients[0].send('QUICK_MATCH', { tier });
  await status(clients[0], 'MATCHING', 1);
  clients[0].send('CANCEL_MATCH');
  await status(clients[0], 'CANCELLED', 0);
  await checkAccounts(api, gold);
  count('cancelled');
  for (const client of clients) {
    client.send('QUICK_MATCH', { tier });
    for (const queued of clients.slice(0, client.seat + 1)) await status(queued, 'MATCHING', client.seat + 1);
  }
  const matched = await Promise.all(clients.map(c => status(c, 'MATCHED', 4)));
  const room = app.rooms.roomsByCode.get(matched[0].roomCode);
  gold.roomId = room.roomId;
  for (const account of accounts) {
    account.balance -= serviceFee;
    account.expected.push(['gold_table_fee', -serviceFee, account.balance]);
  }
  for (const client of clients) {
    assert.equal(matched[client.seat].roomCode, room.roomCode);
    checkSnapshot((await client.receive('ROOM_STATE')).room, gold);
    count('feesChecked');
  }
  await checkAccounts(api, gold);
  count(tier);
  return room;
}

export async function checkGoldRound({ gold, events }, api, all, reconnect, views) {
  const { roundIndex, roundDeltas } = views[0].roundResult;
  const before = gold.accounts.map(a => a.balance);
  let clippedSeat = -1;
  for (const [seat, account] of gold.accounts.entries()) {
    const raw = roundDeltas[seat];
    account.balance = Math.max(0, before[seat] + raw);
    account.delta = account.balance - before[seat];
    if (raw !== account.delta) {
      clippedSeat = seat;
      count('floored');
    }
    if (raw !== 0) account.expected.push([raw > 0 ? 'gold_match_win' : 'gold_match_loss', account.delta, account.balance]);
    count('goldSettlements');
  }
  const actual = gold.accounts.map(a => a.delta);
  const balances = gold.accounts.map(a => a.balance);
  gold.rounds.push({ roundIndex, before, roundDeltas, actual, balances });
  const snapshots = await all('ROOM_STATE');
  for (const [seat, snapshot] of snapshots.entries()) {
    checkSnapshot(snapshot.room, gold);
    const received = events.filter(e => e.seat === seat && e.message);
    const end = received.findIndex(e => e.message.state?.roundResult?.roundIndex === roundIndex);
    const prior = received.slice(0, end).findLast(e => e.message.type === 'ROOM_STATE');
    checkSnapshot(prior.message.room, gold);
  }
  await checkAccounts(api, gold);
  if (roundIndex === 1) {
    assert.ok(clippedSeat >= 0, `No capped loss for ${gold.tier}`);
    const client = await reconnect(clippedSeat);
    checkSnapshot((await client.receive('ROOM_STATE')).room, gold);
    assert.deepEqual((await client.receive('GAME_STATE')).state, views[clippedSeat]);
    assert.deepEqual((await client.receive('ROUND_SETTLEMENT')).result, views[clippedSeat].roundResult);
    await checkAccounts(api, gold);
    return clippedSeat;
  }
}
