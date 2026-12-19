import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filterReplayRecords, getReplayCareerSummary } from './replayStats';
import type { MatchRecordVM } from '../types/viewModel';

const record = (overrides: Partial<MatchRecordVM>): MatchRecordVM => ({
  id: 'r', roomCode: 'R', playedAt: '', rounds: 1, myDelta: 0, winnerName: '对手',
  modeLabel: '联机茶楼', players: [{ nickname: '我', score: 0 }, { nickname: '对手', score: 1 }],
  ...overrides,
});

describe('ReplayViewer 纯逻辑统计', () => {
  it('联机筛选排除单机金币，胜局口径与生涯统计一致', () => {
    const records = [
      record({ id: 'offline-gold', modeLabel: '单机金币·初级场', myDelta: 20, winnerName: '我', mySeat: 0, huLabels: ['平胡'] }),
      record({ id: 'online-win', modeLabel: '联机茶楼', myDelta: 10, winnerName: '我', mySeat: 0, huLabels: ['平胡'] }),
      record({ id: 'online-loss', modeLabel: '联机茶楼', myDelta: -10, huLabels: ['碰胡'] }),
    ];
    assert.deepEqual(filterReplayRecords(records, 'online').map((item) => item.id), ['online-win', 'online-loss']);
    assert.deepEqual(filterReplayRecords(records, 'wins').map((item) => item.id), ['offline-gold', 'online-win']);
    const summary = getReplayCareerSummary(records);
    assert.equal(summary.wins, 2);
    assert.equal(summary.fan, '平胡');
  });

  it('空记录和无大牌筛选保持可判定结果', () => {
    assert.deepEqual(filterReplayRecords([], 'big'), []);
    assert.equal(getReplayCareerSummary([]).fan, '—');
  });
});
