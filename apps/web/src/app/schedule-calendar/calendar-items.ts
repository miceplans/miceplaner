import type { EventListItemDto } from '../../lib/api/generated/model';

/**
 * 대시보드 캘린더에 보일 행사: 공개 캘린더에 켰거나 내가 멤버인 행사. 상태가 '종료'인 행사는 뺀다.
 * memberOnly(내 행사 탭)면 내가 멤버로 지정된 행사만 보인다.
 */
export function isCalendarScoped(ev: Pick<EventListItemDto, 'status' | 'publicVisible' | 'isMember'>, memberOnly = false): boolean {
  return ev.status !== '종료' && (ev.isMember || (!memberOnly && ev.publicVisible));
}
