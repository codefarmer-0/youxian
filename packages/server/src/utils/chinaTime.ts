const CHINA_OFFSET_MS = 8 * 3_600_000;
const DAY_MS = 86_400_000;

export interface ChinaDateInfo {
  today: string;
  yesterday: string;
  dayOfWeek: number;
  hour: number;
  year: number;
  month: number;
  day: number;
}

function formatDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function dateStringAtChinaOffset(nowMs: number): string {
  const shifted = new Date(nowMs + CHINA_OFFSET_MS);
  return formatDate(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

export function getChinaDateStr(nowMs = Date.now()): string {
  return dateStringAtChinaOffset(nowMs);
}

export function getChinaDateInfo(nowMs = Date.now()): ChinaDateInfo {
  const shifted = new Date(nowMs + CHINA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  return {
    today: formatDate(year, month, day),
    yesterday: dateStringAtChinaOffset(nowMs - DAY_MS),
    dayOfWeek: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    year,
    month,
    day,
  };
}
