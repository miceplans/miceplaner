import { expect, it } from 'vitest';
import type { EventProductDto } from '../../lib/api/generated/model';
import { NO_FILTER, matchesScope, trackedProducts } from './products-model';

const product: EventProductDto = {
  id: 'p1', eventId: 'e1', name: '현수막', part: '디자인', dueOn: '2026-12-10', size: '', qty: '', material: '', vendor: '모어', contact: '', note: '',
  negotiating: false, status: 'pending', updatedAt: '2026-12-01T00:00:00.000Z',
};
const events = [{ id: 'e1', name: '겨울 행사', status: '진행중' as const }, { id: 'e2', name: '지난 행사', status: '종료' as const }];

it('종료된 행사와 모르는 행사의 제작물은 빼고 지연을 표시한다', () => {
  const list = trackedProducts(
    [product, { ...product, id: 'p2', status: 'success' }, { ...product, id: 'p3', dueOn: null }, { ...product, id: 'p4', eventId: 'e2' }, { ...product, id: 'p5', eventId: 'x' }],
    events, '2026-12-17',
  );
  expect(list.map((p) => [p.id, p.event, p.late])).toEqual([['p1', '겨울 행사', true], ['p2', '겨울 행사', false], ['p3', '겨울 행사', false]]);
});

it('파트·행사·검색어로 거른다', () => {
  const [p] = trackedProducts([product], events, '2026-12-17');
  expect([
    NO_FILTER, { ...NO_FILTER, part: '영상' as const }, { ...NO_FILTER, eventId: 'e2' }, { ...NO_FILTER, query: ' 모어 ' }, { ...NO_FILTER, query: '없음' },
  ].map((f) => matchesScope(p!, f))).toEqual([true, false, false, true, false]);
});
