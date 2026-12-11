import { describe, expect, it } from 'vitest';
import { mayEditItem, mayToggleItem, type CheckItem } from './event-checklist-model';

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
});
