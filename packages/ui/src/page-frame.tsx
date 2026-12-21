'use client';

import type { ReactNode } from 'react';
import { useSidebarToggle } from './sidebar';
import { TopbarSearch } from './topbar-search';
import { TopbarInstall } from './topbar-install';

const A = '/assets/flow';

/** 상단바 좌측의 뒤로가기. 바로 열린 화면에서도 갈 곳이 있도록 방문 기록 대신 상위 화면 주소로 간다. */
export function BackLink({ href, label = '뒤로가기' }: { href: string; label?: string }): ReactNode {
  return (
    <a href={href} className="flex h-[28px] shrink-0 items-center gap-[4px] rounded-sm px-[8px] text-base text-fg-secondary no-underline hover:bg-surface-chip hover:text-fg">
      <svg viewBox="0 0 16 16" fill="none" className="size-[14px]" aria-hidden="true">
        <path d="M10 3 5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="whitespace-nowrap">{label}</span>
    </a>
  );
}

/** 상단바. 좌측(leading/breadcrumb)만 페이지마다 다르다. */
export function FlowTopbar({
  title,
  leading,
  breadcrumb,
  showToggle = false,
  showKbd = true,
}: {
  /** 단일 제목(예: Tasks). breadcrumb와 함께 쓰지 않는다. */
  title?: string;
  /** [상위, 현재] 경로. */
  breadcrumb?: [string, string];
  /** title 대신 좌측에 넣을 임의 요소(예: 행사 선택 드롭다운). */
  leading?: ReactNode;
  showToggle?: boolean;
  showKbd?: boolean;
}): ReactNode {
  const toggleSidebar = useSidebarToggle();
  return (
    <div className="flex h-[56px] w-full shrink-0 items-center gap-[12px] border-b border-solid border-border bg-surface px-[16px]">
      {showToggle ? (
        <button type="button" aria-label="사이드바 토글" onClick={toggleSidebar} className="flex size-[28px] shrink-0 items-center justify-center rounded-sm hover:bg-surface-chip max-md:hidden">
          <img alt="" src={`${A}/toggle-icon.svg`} className="size-[16px]" />
        </button>
      ) : null}
      <div className="flex h-full min-w-0 items-center gap-[6px]">
        {leading}
        {title ? <p title={title} className="truncate text-base font-semibold text-fg">{title}</p> : null}
        {breadcrumb ? (
          <>
            <p className="shrink-0 whitespace-nowrap text-base text-fg-secondary">{breadcrumb[0]}</p>
            <img alt="" src={`${A}/crumb-chevron.svg`} className="size-[13px] shrink-0" />
            <p title={breadcrumb[1]} className="truncate text-base font-semibold text-fg">{breadcrumb[1]}</p>
          </>
        ) : null}
      </div>
      <div className="h-px min-w-px flex-1" />
      {/* 모바일에서는 검색을 앱 머리글, 앱 설치를 메뉴 서랍에 둔다(AppShell). */}
      <div className="contents max-md:hidden">
        <TopbarInstall />
        <TopbarSearch showKbd={showKbd} />
      </div>
      <a href="/events/new" className="flex h-[30px] shrink-0 items-center gap-[6px] rounded-sm bg-brand px-[12px]">
        <img alt="" src={`${A}/plus-icon.svg`} className="size-[14px]" />
        <span className="whitespace-nowrap text-base font-semibold text-fg-inverse">행사 추가</span>
      </a>
    </div>
  );
}

/** AppShell 안쪽 콘텐츠 영역(1200px): 상단바 + 본문(Main). */
export function PageFrame({
  topbar,
  fab,
  mainClassName = '',
  children,
}: {
  topbar: ReactNode;
  /** 페이지 전용 우하단 플로팅 요소. AI FAB은 루트 레이아웃에서 전역으로 렌더링한다. */
  fab?: ReactNode;
  mainClassName?: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div className="flex min-h-[900px] flex-col leading-[normal]">
      {topbar}
      <div className={`relative flex flex-1 flex-col bg-surface ${mainClassName}`}>
        {children}
        {fab}
      </div>
    </div>
  );
}

/** 페이지 상단바(h56·px16·하단 보더): 좌측 페이지 제목, 우측 보조 동작. 고객사·알림 등 단순 화면의 표준 머리글. */
export function PageTopbar({ title, children }: { title: ReactNode; children?: ReactNode }): ReactNode {
  return (
    <div className="flex h-[56px] w-full shrink-0 items-center gap-[12px] border-b border-solid border-border bg-surface px-[16px] leading-[normal]">
      <div className="flex h-full min-w-0 items-center">
        {typeof title === 'string' ? <h1 className="truncate whitespace-nowrap text-base font-medium text-fg">{title}</h1> : title}
      </div>
      <div className="h-px min-w-px flex-1" />
      {children}
    </div>
  );
}

/** 페이지 본문 영역: 흰 배경 · px24 · py20 · 세로 간격 16. */
export function PageBody({ className = '', children }: { className?: string; children: ReactNode }): ReactNode {
  return <div className={`flex min-h-px w-full flex-1 flex-col items-start gap-[16px] bg-surface px-[24px] py-[20px] max-md:px-[16px] ${className}`}>{children}</div>;
}
