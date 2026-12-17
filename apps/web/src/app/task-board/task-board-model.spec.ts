import { describe, expect, it } from 'vitest';
import type { GeneralTaskDto } from '../../lib/api/generated/model';
import { ALL, NO_EVENT, assigneeOptions, calendarTasks, matchesEvent, tasksFromGeneral } from './task-board-model';

const dto: GeneralTaskDto = {
  id: 'g1', title: '제안서', status: '할 일', cancelReason: '', dueOn: '2020-01-01', assigneeId: 'u1', version: 1, createdBy: 'u2', completedAt: null,
  createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z',
};
const names = new Map([['u1', '담당'], ['u2', '작성']]);

describe('행사 없는 할 일', () => {
  it('행사 없이 보드의 할 일이 되고 지난 마감은 지연으로 본다', () => {
    expect(tasksFromGeneral([dto], names)[0]).toMatchObject({ eventId: null, event: NO_EVENT, who: '담당', createdBy: '작성', late: true });
    expect(tasksFromGeneral([{ ...dto, status: '취소', cancelReason: '보류' }], names)[0]).toMatchObject({ late: false, cancelReason: '보류' });
  });
  it('행사 필터에서 따로 고를 수 있다', () => {
    const general = { eventId: null };
    const event = { eventId: 'e1' };
    expect([matchesEvent(general, ALL), matchesEvent(general, NO_EVENT), matchesEvent(general, 'e1')]).toEqual([true, true, false]);
    expect([matchesEvent(event, ALL), matchesEvent(event, NO_EVENT), matchesEvent(event, 'e1')]).toEqual([true, false, true]);
  });
});

it('이름이 같은 담당자는 이메일로 구분한다', () => {
  expect(assigneeOptions([{ id: '1', name: '김', email: 'a@x' }, { id: '2', name: '김', email: 'b@x' }, { id: '3', name: '이', email: 'c@x' }]).map((o) => o.label)).toEqual(['김 (a@x)', '김 (b@x)', '이']);
});

it('할 일 캘린더는 끝나지 않고 날짜가 있는 할 일만 그린다', () => {
  const [base] = tasksFromGeneral([dto], names);
  const task = { ...base!, startsOn: null, due: '2026-12-20' };
  const { dated, undated } = calendarTasks([
    task, { ...task, startsOn: '2026-12-18' }, { ...task, startsOn: '2026-12-19', due: null }, { ...task, due: null }, { ...task, status: '완료' }, { ...task, status: '취소' },
  ]);
  expect(dated.map((d) => [d.start, d.end])).toEqual([['2026-12-20', '2026-12-20'], ['2026-12-18', '2026-12-20'], ['2026-12-19', '2026-12-19']]);
  expect(undated).toBe(1);
});
