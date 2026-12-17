import { describe, expect, it } from 'vitest';
import { isCalendarScoped } from './calendar-items';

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
