import { describe, expect, it } from 'vitest';
import { dueAsBar, isCalendarScoped, itemRange } from './calendar-items';

describe('isCalendarScoped', () => {
  it('공개 행사나 내가 멤버인 행사만 대시보드 캘린더 범위에 넣는다', () => {
    expect(isCalendarScoped({ status: '진행중', publicVisible: true, isMember: false })).toBe(true);
    expect(isCalendarScoped({ status: '진행중', publicVisible: false, isMember: true })).toBe(true);
    expect(isCalendarScoped({ status: '진행중', publicVisible: false, isMember: false })).toBe(false);
  });
  it('내 행사 탭(memberOnly)에서는 내가 멤버인 행사만 넣는다', () => {
    expect(isCalendarScoped({ status: '진행중', publicVisible: true, isMember: false }, true)).toBe(false);
    expect(isCalendarScoped({ status: '진행중', publicVisible: true, isMember: true }, true)).toBe(true);
  });
  it("상태가 '종료'인 행사는 뺀다", () => {
    expect(isCalendarScoped({ status: '종료', publicVisible: true, isMember: true })).toBe(false);
    expect(isCalendarScoped({ status: '종료', publicVisible: true, isMember: true }, true)).toBe(false);
  });
});

describe('itemRange', () => {
  it('시작일~마감일이 모두 있으면 그 기간을 쓴다', () => {
    expect(itemRange({ startsOn: '2026-12-01', dueOn: '2026-12-05' })).toEqual({ start: '2026-12-01', end: '2026-12-05' });
  });
  it('순서가 뒤집혀 있으면 앞선 날짜를 시작으로 본다', () => {
    expect(itemRange({ startsOn: '2026-12-05', dueOn: '2026-12-01' })).toEqual({ start: '2026-12-01', end: '2026-12-05' });
  });
  it('날짜가 하나뿐이면 그 날 하루로 본다', () => {
    expect(itemRange({ startsOn: '2026-12-03', dueOn: null })).toEqual({ start: '2026-12-03', end: '2026-12-03' });
    expect(itemRange({ startsOn: null, dueOn: '2026-12-04' })).toEqual({ start: '2026-12-04', end: '2026-12-04' });
  });
  it('날짜가 없으면 그리지 않는다', () => {
    expect(itemRange({ startsOn: null, dueOn: null })).toBeNull();
  });
});

describe('dueAsBar', () => {
  it('마감일만 있는 할 일은 하루짜리 기간으로 바꾼다', () => {
    expect(dueAsBar({ id: 'a', title: 't', due: '2026-12-03' })).toEqual({ id: 'a', title: 't', due: '2026-12-03', start: '2026-12-03', end: '2026-12-03' });
  });
  it('기간이 있는 할 일은 그대로 둔다', () => {
    const todo = { id: 'b', title: 't', start: '2026-12-01', end: '2026-12-02' };
    expect(dueAsBar(todo)).toBe(todo);
  });
});
