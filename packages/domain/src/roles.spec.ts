import { describe, expect, it } from 'vitest';
import { ROLES, bypassesItemOwnership, canLinkClientAccount } from './roles';

describe('Client 계정 연결 권한 (명세 F-07)', () => {
  it('Super Admin만 Client 계정을 고객사에 연결한다', () => {
    expect(ROLES.filter(canLinkClientAccount)).toEqual(['super_admin']);
  });
});

describe('항목 만든 사람·담당자 제한 예외', () => {
  it('Super Admin(대표)만 만든 사람·담당자 제한 없이 항목을 수정·삭제·완료한다', () => {
    expect(ROLES.filter(bypassesItemOwnership)).toEqual(['super_admin']);
  });
});
