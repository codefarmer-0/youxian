export interface CareerRankMeta {
  title: string;
  art: string;
  color: string;
  border: string;
  bg: string;
}

export function getCareerRankMeta(wins: number): CareerRankMeta {
  if (wins >= 80) {
    return {
      title: '攸县雀圣',
      art: './art/badge_rank_gold_qilin.webp',
      color: '#fef08a',
      border: 'rgba(253, 224, 71, 0.72)',
      bg: 'linear-gradient(135deg, rgba(168, 28, 24, 0.72), rgba(146, 82, 12, 0.62))',
    };
  }
  if (wins >= 20) {
    return {
      title: '洣水名家',
      art: './art/badge_rank_jade_crane.webp',
      color: '#a7f3d0',
      border: 'rgba(110, 231, 183, 0.62)',
      bg: 'linear-gradient(135deg, rgba(10, 82, 58, 0.72), rgba(6, 50, 36, 0.64))',
    };
  }
  return {
    title: '初涉茶寮',
    art: './art/badge_rank_bronze_lotus.webp',
    color: '#f3d299',
    border: 'rgba(217, 155, 78, 0.6)',
    bg: 'linear-gradient(135deg, rgba(96, 54, 24, 0.66), rgba(48, 24, 10, 0.64))',
  };
}
