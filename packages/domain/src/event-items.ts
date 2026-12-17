import type { Role } from './roles';

/** 명세 F-03: Event 아래 Program → Task → Subtask 한 계층. */
export const ITEM_KINDS = ['program', 'task', 'subtask'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** 상위 항목의 종류. Program은 상위가 없다. */
export const PARENT_KIND: Record<ItemKind, ItemKind | null> = { program: null, task: 'program', subtask: 'task' };

/** 할 일 보드 열과 같은 상태값 (초안: 명세 7절 확정 전). */
export const ITEM_STATUSES = ['할 일', '진행 중', '검토 대기', '보류', '취소', '완료'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const PRODUCT_PARTS = ['디자인', '영상', '3D'] as const;
export type ProductPart = (typeof PRODUCT_PARTS)[number];

/** 행사 목록 상태 배지와 같은 값. Figma '상태 태그' 순서를 따른다. */
export const EVENT_STATUSES = ['진행중', '성공', '확인중', '실패', '만료', '보류중', '제출', '반려', '종료'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const NOTIFICATION_KINDS = ['assigned', 'schedule_changed', 'due_soon', 'member_changed', 'pm_transferred', 'client_application', 'notice', 'leave_requested', 'leave_rejected'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

const ITEM_EDITORS: readonly Role[] = ['super_admin', 'pm', 'am', 'member'];
const MEMBER_MANAGERS: readonly Role[] = ['super_admin', 'pm', 'am'];

/**
 * 계정 역할과 행사 멤버 역할로 행사 안의 권한 역할을 정한다. DB의 current_event_role과 같은 규칙이다:
 * Super Admin·Client는 계정 역할 그대로, 디자인·영상 담당은 일반 멤버, 멤버가 아니면 staff다.
 * 화면이 버튼을 보일지 정할 때 쓰며, 최종 판정은 서버와 RLS가 다시 한다.
 */
export function eventRoleOf(accountRole: string | null | undefined, memberRole: string | null | undefined): Role {
  if (accountRole === 'super_admin' || accountRole === 'client') return accountRole;
  if (memberRole === 'design' || memberRole === 'video') return 'member';
  if (memberRole === 'pm' || memberRole === 'am' || memberRole === 'member') return memberRole;
  return 'staff';
}

/** Program 이하 항목과 행사 기본 정보 편집: 행사 멤버(PM·AM 포함)와 Super Admin. Staff는 조회만 한다. */
export const canEditEventItems = (role: Role): boolean => ITEM_EDITORS.includes(role);

/** 멤버 추가·삭제는 PM·AM과 Super Admin. */
export const canManageMembers = (role: Role): boolean => MEMBER_MANAGERS.includes(role);

/** 비로그인 공개 캘린더 노출(공개 상태) 변경은 PM·AM과 Super Admin (명세 F-07, 감사 로그 대상). */
export const canChangeEventPublicVisibility = (role: Role): boolean => MEMBER_MANAGERS.includes(role);

/** 행사 상태(진행중·성공 등) 변경은 PM·AM과 Super Admin (2026-11-24 결정). */
export const canChangeEventStatus = (role: Role): boolean => MEMBER_MANAGERS.includes(role);

/** 행사 삭제는 PM과 Super Admin. */
export const canDeleteEvent = (role: Role): boolean => role === 'super_admin' || role === 'pm';

/**
 * PM 변경은 내부 직원 누구나 한다(2026-12-03 결정). 행사 멤버가 아니어도 되고, Client만 막는다.
 * DB 함수 change_event_pm이 같은 규칙을 다시 강제한다.
 */
export const canChangeEventPm = (role: Role): boolean => role !== 'client';

/** 행사 없는 할 일: 제목·마감일·담당자 수정과 삭제는 만든 사람과 Super Admin. */
export const canEditGeneralTask = (role: Role, createdBy: string, userId: string): boolean => role === 'super_admin' || createdBy === userId;

/** 행사 없는 할 일: 상태는 담당자도 바꾼다. */
export const canMoveGeneralTask = (role: Role, task: { createdBy: string; assigneeId: string | null }, userId: string): boolean =>
  canEditGeneralTask(role, task.createdBy, userId) || task.assigneeId === userId;

/** 완료는 담당자(없으면 만든 사람)와 Super Admin만 한다. 행사 할 일과 같은 규칙이다 (명세 3.1). */
export const canCompleteTask = (role: Role, task: { createdBy: string; assigneeId: string | null }, userId: string): boolean =>
  role === 'super_admin' || (task.assigneeId ?? task.createdBy) === userId;
