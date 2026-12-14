const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 'YYYY-MM-DD'의 요일 한 글자. 시간대 영향을 받지 않도록 로컬 날짜로 계산한다. */
export function weekdayOf(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  return WEEKDAYS[new Date(y, m - 1, d).getDay()]!;
}

/** 표시용 날짜 문자열 뒤에 ' (월)'처럼 요일을 붙인다. 날짜가 올바르지 않으면 그대로 둔다. */
export function withWeekday(label: string, iso: string): string {
  const w = weekdayOf(iso);
  return w ? `${label} (${w})` : label;
}
