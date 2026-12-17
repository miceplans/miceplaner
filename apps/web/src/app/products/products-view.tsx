'use client';

import { useMemo, useState } from 'react';
import { Input, PageBody, PageTopbar, SegmentControl, Select } from '@miceplans/ui';
import { canTrackProducts } from '@miceplans/ui/sidebar';
import { getToken } from '../../lib/api';
import { useEventsList, useGetMe, useProductsList } from '../../lib/api/generated/endpoints';
import { withWeekday } from '../../lib/weekday';
import { NO_FILTER, STATUSES, matchesScope, trackedProducts, type ProductFilter } from './products-model';

const PARTS: { value: ProductFilter['part']; label: string }[] = [
  { value: 'all', label: '전체' }, { value: '디자인', label: '디자인' }, { value: '영상', label: '영상' }, { value: '3D', label: '3D' },
];
const COLUMNS = 'grid grid-cols-[110px_minmax(180px,2fr)_minmax(160px,1.5fr)_70px_90px_70px_minmax(120px,1fr)_minmax(130px,1fr)] items-center gap-[12px] px-[16px]';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 모든 행사의 제작물을 마감일 순으로 추적한다 (명세 F-16). 조회 전용이며 누르면 그 행사의 제작물 탭으로 간다. */
export function ProductsView() {
  const me = useGetMe({ query: { enabled: getToken() !== null, staleTime: Infinity } });
  const allowed = canTrackProducts(me.data);
  const products = useProductsList({ query: { enabled: allowed, staleTime: 30_000 } });
  const events = useEventsList(undefined, { query: { enabled: allowed } });
  const [filter, setFilter] = useState<ProductFilter>(NO_FILTER);
  const patch = (next: Partial<ProductFilter>) => setFilter((prev) => ({ ...prev, ...next }));

  const tracked = useMemo(() => trackedProducts(products.data ?? [], events.data ?? [], today()), [products.data, events.data]);
  const eventOptions = useMemo(() => [...new Map(tracked.map((p) => [p.eventId, p.event]))], [tracked]);
  const scoped = tracked.filter((p) => matchesScope(p, filter));
  const rows = filter.status === 'all' ? scoped : scoped.filter((p) => p.status === filter.status);
  const late = scoped.filter((p) => p.late).length;

  if (me.isSuccess && !allowed) {
    return (
      <div className="flex min-h-[900px] flex-col">
        <PageTopbar title="제작물" />
        <PageBody><p className="m-0 text-base text-fg-secondary">디자인팀과 최고 관리자만 쓰는 화면입니다. 행사별 제작물은 행사 상세의 제작물 탭에서 볼 수 있습니다.</p></PageBody>
      </div>
    );
  }

  const loading = me.isPending || products.isPending || events.isPending;
  return (
    <div className="flex min-h-[900px] flex-col">
      <PageTopbar title="제작물" />
      <PageBody className="gap-[16px]">
        <div className="flex w-full flex-wrap items-center gap-[10px]">
          <div className="shrink-0"><SegmentControl options={PARTS} value={filter.part} onChange={(part) => patch({ part })} /></div>
          <Select aria-label="행사" value={filter.eventId} onChange={(e) => patch({ eventId: e.target.value })} className="w-[220px]">
            <option value="all">전체 행사</option>
            {eventOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </Select>
          <Input aria-label="제작물 검색" placeholder="품명, 행사, 업체 검색" value={filter.query} onChange={(e) => patch({ query: e.target.value })} className="w-[220px]" />
          {late ? <span className="text-base font-semibold text-error-delay">마감 지남 {late}건</span> : null}
        </div>
        <div role="group" aria-label="상태" className="flex flex-wrap gap-[8px]">
          {[{ value: 'all' as const, label: '전체' }, ...STATUSES].map((s) => {
            const on = filter.status === s.value;
            return (
              <button key={s.value} type="button" aria-pressed={on} onClick={() => patch({ status: s.value })} className={`flex h-[34px] items-center gap-[6px] rounded-full border border-solid px-[14px] text-base ${on ? 'border-brand bg-brand-tint font-semibold text-brand' : 'border-border bg-surface text-fg-secondary'}`}>
                {s.label}<span>{s.value === 'all' ? scoped.length : scoped.filter((p) => p.status === s.value).length}</span>
              </button>
            );
          })}
        </div>
        <div className="w-full overflow-x-auto rounded-lg border border-solid border-border">
          <div className="min-w-[1060px]">
            <div className={`${COLUMNS} h-[40px] border-b border-solid border-border bg-surface-sidebar text-sm font-medium text-fg-secondary`}>
              <span>마감일</span><span>품명</span><span>행사</span><span>파트</span><span>상태</span><span>수량</span><span>발주업체</span><span>업체 담당자</span>
            </div>
            {rows.map((p) => {
              const status = STATUSES.find((s) => s.value === p.status)!;
              return (
                <a key={p.id} href={`/events/detail?id=${encodeURIComponent(p.eventId)}&tab=${encodeURIComponent('제작물')}`} className={`${COLUMNS} min-h-[52px] border-b border-solid border-border text-base text-fg no-underline last:border-b-0 hover:bg-surface-muted`}>
                  <span className={`whitespace-nowrap ${p.late ? 'font-semibold text-error-delay' : 'text-fg-secondary'}`}>{p.dueOn ? withWeekday(`${p.dueOn.slice(5, 7)}.${p.dueOn.slice(8, 10)}`, p.dueOn) : '미정'}{p.late ? ' 지연' : ''}</span>
                  <span title={p.name} className="truncate font-semibold">{p.name || '이름 없음'}</span>
                  <span title={p.event} className="truncate text-fg-secondary">{p.event}</span>
                  <span>{p.part}</span>
                  <span><span className={`whitespace-nowrap rounded-full px-[9px] py-[4px] text-xs font-semibold ${status.tone}`}>{status.label}</span></span>
                  <span title={p.qty} className="truncate">{p.qty || '-'}</span>
                  <span title={p.vendor} className="truncate">{p.vendor || '-'}</span>
                  <span title={p.contact} className="truncate">{p.contact || '-'}</span>
                </a>
              );
            })}
            {!rows.length ? (
              <p className="m-0 px-[16px] py-[20px] text-base text-fg-tertiary">
                {products.isError || events.isError ? '제작물을 불러오지 못했습니다.' : loading ? '제작물을 불러오는 중입니다.' : tracked.length ? '조건에 맞는 제작물이 없습니다.' : '진행 중인 행사에 등록된 제작물이 없습니다.'}
              </p>
            ) : null}
          </div>
        </div>
      </PageBody>
    </div>
  );
}
