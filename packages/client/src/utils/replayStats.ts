import type { MatchRecordVM } from '../types/viewModel';

export function isWinningReplayRecord(record: MatchRecordVM): boolean {
  return record.myDelta > 0 || record.winnerName === record.players[record.mySeat ?? 0]?.nickname;
}

export function filterReplayRecords(
  records: MatchRecordVM[],
  filter: 'all' | 'offline' | 'online' | 'wins' | 'big',
): MatchRecordVM[] {
  return records.filter((record) => {
    if (filter === 'offline') return /单机/.test(record.modeLabel);
    if (filter === 'online') return !/单机/.test(record.modeLabel);
    if (filter === 'wins') return isWinningReplayRecord(record);
    if (filter === 'big') {
      return Boolean(record.huLabels?.some((label) => /天胡|地胡|五福|四清|三大|双龙|红胡|黑胡|自摸|提胡/.test(label)));
    }
    return true;
  });
}

export function getReplayCareerSummary(records: MatchRecordVM[]) {
  const wins = records.filter(isWinningReplayRecord).length;
  const best = records.reduce((max, record) => Math.max(max, record.myDelta), 0);
  const counts = new Map<string, number>();
  records.flatMap((record) => record.huLabels ?? []).forEach((label) => {
    counts.set(label, (counts.get(label) || 0) + 1);
  });
  const fan = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))[0]?.[0] || '—';
  return {
    total: records.length,
    wins,
    rate: records.length ? Math.round((wins / records.length) * 100) : 0,
    best,
    fan,
  };
}
