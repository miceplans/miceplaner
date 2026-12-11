import type { PersonalTodo } from '@miceplans/ui';
import type { EventListItemDto } from '../../lib/api/generated/model';

/**
 * 대시보드 캘린더에 스케줄·할 일을 보일 행사: 공개 캘린더에 켰거나 내가 멤버인 행사. 상태가 '종료'인 행사는 뺀다.
 * memberOnly(내 행사 탭)면 내가 멤버로 지정된 행사만 보인다.
 */
export function isCalendarScoped(ev: Pick<EventListItemDto, 'status' | 'publicVisible' | 'isMember'>, memberOnly = false): boolean {
  return ev.status !== '종료' && (ev.isMember || (!memberOnly && ev.publicVisible));
}

/** 마감일만 있는 할 일을 그 날 하루짜리 기간으로 바꿔 빗금 막대로 그리게 한다. */
export function dueAsBar(todo: PersonalTodo): PersonalTodo {
  return todo.start === undefined && todo.due !== undefined ? { ...todo, start: todo.due, end: todo.due } : todo;
}

type ItemDates = { startsOn: string | null; dueOn: string | null };

/** 항목의 표시 기간. 시작일~마감일이 모두 있으면 그 기간, 하나만 있으면 그 날 하루다. 날짜가 없으면 null. */
export function itemRange({ startsOn, dueOn }: ItemDates): { start: string; end: string } | null {
  if (startsOn && dueOn) return startsOn <= dueOn ? { start: startsOn, end: dueOn } : { start: dueOn, end: startsOn };
  const day = startsOn ?? dueOn;
  return day ? { start: day, end: day } : null;
}
