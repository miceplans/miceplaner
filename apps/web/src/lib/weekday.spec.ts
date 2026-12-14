import { describe, expect, it } from 'vitest';
import { weekdayOf, withWeekday } from './weekday';

describe('요일 표시', () => {
  it('날짜의 요일을 구한다', () => {
    expect(weekdayOf('2026-12-14')).toBe('월');
    expect(weekdayOf('2026-11-01')).toBe('일');
    expect(weekdayOf('2026-12-19T10:00')).toBe('토');
  });

  it('표시 문자열 뒤에 요일을 붙인다', () => {
    expect(withWeekday('12.14', '2026-12-14')).toBe('12.14 (월)');
  });

  it('잘못된 날짜는 그대로 둔다', () => {
    expect(weekdayOf('')).toBe('');
    expect(withWeekday('-', '')).toBe('-');
  });
});
