import { describe, expect, it } from 'vitest';
import { monthAgenda } from './month-agenda';

const cursor = { year: 2026, month: 12 };

describe('monthAgenda', () => {
  it('그 달과 겹치는 행사와 할 일을 시작일 순으로 모은다', () => {
    const items = monthAgenda(
      cursor,
      [
        { id: 'a', title: '연말 행사', start: '2026-12-30', end: '2027-01-02' },
        { id: 'b', title: '지난달부터', start: '2026-11-29', end: '2026-12-01' },
        { id: 'c', title: '1월 행사', start: '2027-01-03', end: '2027-01-04' },
        { id: 'd', title: '작년 12월', start: '2025-12-10', end: '2025-12-11' },
      ],
      [{ id: 't', title: '마감', due: '2026-12-10' }],
    );
    expect(items.map((item) => item.key)).toEqual(['event-b', 'todo-t', 'event-a']);
  });

  it('날짜가 없는 할 일은 빼고, 종료일이 시작일보다 빠르면 하루짜리로 본다', () => {
    const items = monthAgenda(cursor, [{ id: 'a', title: '행사', start: '2026-12-05', end: '2026-12-01' }], [{ id: 't', title: '날짜 없음' }]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ start: '2026-12-05', end: '2026-12-05' });
  });
});
