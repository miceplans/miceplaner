import type { EventListItemDto, EventProductDto } from '../../lib/api/generated/model';

export type ProductStatus = EventProductDto['status'];

/** 승인 흐름 순서. 이름은 행사 상세의 디자인 요청과 같다. */
export const STATUSES: { value: ProductStatus; label: string; tone: string }[] = [
  { value: 'draft', label: '작성 중', tone: 'bg-surface-chip text-fg-secondary' },
  { value: 'pending', label: '승인 대기', tone: 'bg-brand-tint text-brand' },
  { value: 'reject', label: '반려', tone: 'bg-error-bg text-error-delay' },
  { value: 'success', label: '승인 완료', tone: 'bg-success-bg text-success-deep' },
];

export type TrackedProduct = EventProductDto & { event: string; late: boolean };

export type ProductFilter = { part: EventProductDto['part'] | 'all'; status: ProductStatus | 'all'; eventId: string; query: string };
export const NO_FILTER: ProductFilter = { part: 'all', status: 'all', eventId: 'all', query: '' };

/** 행사 이름을 붙인다. 종료된 행사의 제작물은 추적하지 않는다. 승인 완료가 아닌데 마감일이 지났으면 지연이다. */
export function trackedProducts(products: readonly EventProductDto[], events: readonly Pick<EventListItemDto, 'id' | 'name' | 'status'>[], today: string): TrackedProduct[] {
  const open = new Map(events.filter((e) => e.status !== '종료').map((e) => [e.id, e.name]));
  return products.flatMap((p) => {
    const event = open.get(p.eventId);
    return event === undefined ? [] : [{ ...p, event, late: p.status !== 'success' && p.dueOn !== null && p.dueOn < today }];
  });
}

/** 상태를 뺀 조건만 적용한다. 상태별 건수를 세는 데도 쓴다. */
export function matchesScope(p: TrackedProduct, f: ProductFilter): boolean {
  const q = f.query.trim().toLowerCase();
  return (f.part === 'all' || p.part === f.part) && (f.eventId === 'all' || p.eventId === f.eventId)
    && (!q || [p.name, p.event, p.vendor, p.contact].some((v) => v.toLowerCase().includes(q)));
}
