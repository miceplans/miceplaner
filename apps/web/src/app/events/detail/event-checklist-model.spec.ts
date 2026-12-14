import { describe, expect, it } from 'vitest';
import { mayEditItem, mayToggleItem, removeItem, toggleItem, type CheckItem } from './event-checklist-model';

const item: CheckItem = { id: 'a', title: '리허설', done: false, createdBy: '나', assignee: '나' };

describe('항목 편집 권한', () => {
  it('행사 편집 권한이 없으면 만든 사람·담당자여도 바꾸지 못한다', () => {
    expect(mayEditItem({ me: '나', members: [], canEdit: false }, item)).toBe(false);
    expect(mayToggleItem({ me: '나', members: [], canEdit: false }, item)).toBe(false);
  });
  it('편집 권한이 있으면 항목별 규칙(만든 사람 수정·담당자 완료)을 따른다', () => {
    expect(mayEditItem({ me: '나', members: [], canEdit: true }, item)).toBe(true);
    expect(mayEditItem({ me: '남', members: [], canEdit: true }, item)).toBe(false);
    expect(mayToggleItem({ me: '남', members: [], canEdit: true }, item)).toBe(false);
  });
  it('Super Admin은 만든 사람·담당자가 아니어도 수정·삭제·완료한다', () => {
    const admin = { me: '대표', members: [], canEdit: true, admin: true };
    expect(mayEditItem(admin, item)).toBe(true);
    expect(mayToggleItem(admin, item)).toBe(true);
    expect(toggleItem([item], 'a', '대표', true)[0].done).toBe(true);
    expect(removeItem([item], 'a', '대표', true)).toEqual([]);
    expect(removeItem([item], 'a', '대표')).toEqual([item]);
  });
});
