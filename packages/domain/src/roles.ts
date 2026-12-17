/** docs/functional-specification.md 2.2 권한 매트릭스의 역할. */
export const ROLES = ['super_admin', 'pm', 'am', 'member', 'staff', 'client'] as const;
export type Role = (typeof ROLES)[number];

export const isRole = (value: unknown): value is Role => typeof value === 'string' && (ROLES as readonly string[]).includes(value);

/** Client 계정을 고객사에 연결·해제하는 것은 Client가 보는 행사 범위를 바꾸므로 Super Admin만 한다 (명세 F-07). */
/**
 * Super Admin(대표)은 행사 항목의 만든 사람·담당자 제한(수정·삭제는 만든 사람, 완료는 담당자)을 받지 않는다.
 * 행사 단위 권한(삭제·멤버 관리 등)은 eventRoleOf가 super_admin을 그대로 돌려줘 이미 모두 허용된다.
 */
export const bypassesItemOwnership = (role: Role): boolean => role === 'super_admin';

export const canLinkClientAccount = (role: Role): boolean => role === 'super_admin';

/** 회사 바로가기 주소는 Super Admin만 고친다 (명세 F-15). */
export const canManageCompanyLinks = (role: Role): boolean => role === 'super_admin';
