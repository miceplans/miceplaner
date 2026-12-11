'use client';

import { useMemo, useState } from 'react';
import { EventTable, type EventRow } from './event-table';
import { NoticeList } from './notice-list';
import { ViewTabs, type ViewTab } from '@miceplans/ui';
import { AppShell } from '@miceplans/ui/sidebar';
import { ScheduleViewCalendar } from './schedule-calendar/schedule-view-calendar';
import { useEventsList } from '../lib/api/generated/endpoints';
import type { EventListItemDto } from '@miceplans/contracts';

const TABS: ViewTab[] = [
  { label: '전체 행사', icon: '10b86', activeIcon: '753c4', href: '/' },
  { label: '공지', icon: '/assets/sidebar/notifications.svg' },
  { label: '내 행사', icon: '10b86' },
];

/** API 행사를 표 행으로 바꾼다. 아직 데이터 모델에 없는 값(디자인 담당)은 비워 둔다. */
function toRow(event: EventListItemDto): EventRow {
  return {
    id: event.id,
    name: event.name,
    color: event.color,
    startDate: event.startDate,
    endDate: event.endDate,
    priority: event.priority,
    client: event.clientName ?? '',
    pm: event.pmName ?? '',
    am: event.amName ?? '',
    design: event.designName ?? '',
    video: event.videoName ?? '',
    status: event.status,
    place: event.place,
    budget: event.budget,
  };
}

export default function HomePage() {
  const [tab, setTab] = useState(0);
  const events = useEventsList();
  // 상태가 '종료'인 행사는 메인에서 숨긴다(연도별 보기에는 남는다). D-day의 '종료' 표시와는 무관하다.
  // 내 행사 탭은 내가 멤버로 지정된 행사(역할 무관)만 보인다. 판정은 목록 응답의 isMember다.
  const mine = tab === 2;
  const shown = useMemo(
    () => (events.data ?? []).filter((event) => event.status !== '종료' && (!mine || event.isMember)).map(toRow),
    [events.data, mine],
  );
  return (
    <AppShell active="events">
      <div className="flex min-h-screen flex-col leading-[normal]">
        <ViewTabs
          tabs={TABS}
          active={tab}
          onChange={setTab}
          bordered
          action={tab !== 1 ? <a href="/events/new" className="flex h-[32px] items-center gap-[6px] rounded-md bg-brand px-[12px] text-sm font-semibold text-fg-inverse no-underline hover:opacity-90"><span className="text-base font-normal leading-none">+</span> 행사 추가</a> : undefined}
        />
        {tab === 1 ? (
          <NoticeList />
        ) : (
          <div className="flex w-full flex-col gap-[24px]">
            <EventTable key={tab} initial={shown} />
            <ScheduleViewCalendar dashboard memberOnly={mine} gridGap={19} padX={20} />
          </div>
        )}
      </div>
    </AppShell>
  );
}
