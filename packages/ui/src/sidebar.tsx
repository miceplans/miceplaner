'use client';

import { createContext, useContext, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Dialog } from './dialog';
import { createPersistedStore, usePersisted } from './persisted-store';
import { TopbarInstall } from './topbar-install';
import { TopbarSearch } from './topbar-search';

export type SidebarKey =
  | 'events'
  | 'years'
  | 'calendar'
  | 'tasks'
  | 'products'
  | 'leave'
  | 'clients'
  | 'partners'
  | 'links'
  | 'staff'
  | 'notifications'
  /** 사이드바 탭이 아니라 내 프로필에서 여는 화면이다. */
  | 'connections';

const A = '/assets/sidebar';

/** 사이드바 하단에 표시할 로그인 사용자. 앱이 Provider로 주입하며, 없으면 프로필 영역을 숨긴다. */
export type SidebarUser = { name: string; email?: string; jobTitle?: string; team?: string; subTeam?: string; role?: string };
const SidebarUserContext = createContext<SidebarUser | null>(null);
export const SidebarUserProvider = SidebarUserContext.Provider;

/** 사이드바 '최근' 목록의 항목. 앱이 최근 행사 등으로 Provider로 주입한다. */
export type SidebarRecentItem = { name: string; dot: string; start?: Date; end?: Date; href?: string };
const SidebarRecentContext = createContext<SidebarRecentItem[]>([]);
export const SidebarRecentProvider = SidebarRecentContext.Provider;

/** 상단바의 사이드바 토글 버튼이 숨김·표시를 바꾸는 함수. AppShell이 제공한다. */
const SidebarToggleContext = createContext<() => void>(() => {});
export function useSidebarToggle(): () => void {
  return useContext(SidebarToggleContext);
}


/** 이전 표시/숨김 설정의 localStorage 키. 새 설정으로 한 번만 마이그레이션한다. */
const HIDDEN_NAV_KEY = 'miceplans.sidebar.hiddenNav';

/** 사용자가 구성한 표시 탭 순서의 localStorage 키. */
const NAV_ORDER_KEY = 'miceplans.sidebar.navOrder';

/** 비어 있는 전역 내비게이션을 막기 위한 최소 표시 메뉴 수. */
const MIN_VISIBLE = 1;

/** 하이웍스 소속 이름. 영상팀·콘텐츠 제작팀도 이 팀의 소분류로 내려온다. */
export const DESIGN_TEAM = '디자인팀';

/** 제작물 추적 화면(명세 F-16)은 디자인팀과 최고 관리자에게만 보인다. */
export const canTrackProducts = (user: Pick<SidebarUser, 'role' | 'team'> | null | undefined): boolean => user?.role === 'super_admin' || user?.team === DESIGN_TEAM;

const NAV: { key: SidebarKey; label: string; icon: string; size: number; href: string; badge?: number; adminOnly?: boolean; /** 디자인팀과 최고 관리자에게만 보인다 */ designOnly?: boolean }[] = [
  { key: 'events', label: '행사', icon: 'events', size: 16, href: '/' },
  { key: 'years', label: '년도 별 보기', icon: 'schedules', size: 16, href: '/events-by-year-2' },
  { key: 'tasks', label: '할 일', icon: 'tasks', size: 16, href: '/task-board' },
  { key: 'products', label: '제작물', icon: 'products', size: 17, href: '/products', designOnly: true },
  { key: 'leave', label: '연차', icon: 'leave', size: 16, href: '/leave' },
  { key: 'clients', label: '고객사', icon: 'clients', size: 17, href: '/client-list' },
  { key: 'partners', label: '협력사', icon: 'partners', size: 17, href: '/partners' },
  { key: 'links', label: '바로가기', icon: 'links', size: 17, href: '/links' },
  { key: 'staff', label: '직원 관리', icon: 'clients', size: 17, href: '/staff', adminOnly: true },
  { key: 'notifications', label: '알림', icon: 'notifications', size: 16, href: '/notifications' },
];

// 오늘 기준 D-day 계산에 사용한다.
const TODAY = new Date(new Date().setHours(0, 0, 0, 0));

/** 시작 전 D-n, 시작일 D-Day, 종료일까지 진행, 그 뒤 종료 (packages/domain dDayLabel과 같은 규칙). */
function dDayOf(start: Date, end: Date = start): string {
  const diff = Math.round((start.getTime() - TODAY.getTime()) / 86400000);
  if (diff === 0) return 'D-Day';
  if (diff > 0) return `D-${diff}`;
  return end.getTime() >= TODAY.getTime() ? '진행' : '종료';
}

function isSidebarKey(value: unknown): value is SidebarKey {
  return typeof value === 'string' && NAV.some((n) => n.key === value);
}

/** 저장값을 읽는다. null이면 기본 구성이다. */
function decodeNavOrder(raw: unknown): SidebarKey[] | null {
  // 중복·삭제된 키를 제거하고, 새 기본 메뉴는 구성 화면에서 추가할 수 있게 둔다.
  if (Array.isArray(raw)) return raw.filter(isSidebarKey).filter((key, index, all) => all.indexOf(key) === index);
  if (raw !== undefined) return null;
  try {
    // 기존 "표시 설정" 사용자는 현재 표시 중인 순서를 그대로 이어받는다.
    const parsed: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_NAV_KEY) ?? 'null');
    if (!Array.isArray(parsed)) return null;
    const hidden = parsed.filter(isSidebarKey);
    return NAV.filter((n) => !hidden.includes(n.key)).map((n) => n.key);
  } catch {
    return null;
  }
}

const DEFAULT_NAV_ORDER = NAV.map((n) => n.key);
const navOrderStore = createPersistedStore<SidebarKey[] | null>({ key: NAV_ORDER_KEY, fallback: null, decode: decodeNavOrder, encode: (order) => order ?? undefined });

/* ---------- 사이드바 구성 요소(내부 앱·Client 포털 공용) ---------- */

/** 사이드바 틀: 폭 240, bg-surface-sidebar. 모바일에서는 메뉴 서랍(AppShell)을 채운다. */
export const SIDEBAR_FRAME =
  'flex h-full w-[240px] shrink-0 flex-col overflow-hidden bg-surface-sidebar leading-[normal] max-md:w-full';

/** 사이드바 상단 로고 행(h52). */
export function SidebarLogo({ href }: { href?: string }): ReactNode {
  const logo = (
    <div className="flex items-center gap-[7px]">
      <img alt="mice planner" src="/assets/mice-planner-logo.png" className="block h-[11px] w-[116px] object-contain brightness-0" />
      <img alt="" src={`${A}/group5.svg`} className="block h-[26.758px] w-[21px]" />
    </div>
  );
  return (
    <div className="flex h-[52px] shrink-0 items-center pl-[12px] pr-[14px]">
      {href ? <a href={href}>{logo}</a> : logo}
    </div>
  );
}

/** 사이드바 내비 목록. 모바일에서는 손가락으로 누르기 쉽게 항목을 키운다. */
export function SidebarNav({ children }: { children: ReactNode }): ReactNode {
  return (
    <nav className="flex min-h-0 shrink-0 flex-col gap-[2px] overflow-y-auto px-[10px] max-md:shrink">
      {children}
    </nav>
  );
}

/** 사이드바 내비 항목: h32·px10·rounded-sm, 활성 bg-border + 600. */
export function SidebarNavLink({
  href,
  icon,
  iconSize = 16,
  label,
  active,
  badge,
}: {
  href: string;
  icon: string;
  iconSize?: number;
  label: string;
  active: boolean;
  badge?: number;
}): ReactNode {
  return (
    <a
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`flex h-[32px] items-center gap-[10px] rounded-sm px-[10px] text-base max-md:h-[44px] max-md:shrink-0 max-md:text-md ${
        active ? 'bg-border font-semibold text-fg-strong' : 'text-fg'
      }`}
    >
      <img alt="" src={icon} style={{ width: iconSize, height: iconSize }} />
      <span className="whitespace-nowrap">{label}</span>
      {badge ? (
        <>
          <span className="flex-1" />
          <span className="flex h-[18px] items-center justify-center rounded-md bg-brand px-[7px] text-2xs font-semibold text-fg-inverse">{badge}</span>
        </>
      ) : null}
    </a>
  );
}

export function Sidebar({ active, className = '', onClose }: { active: SidebarKey; className?: string; /** 모바일 메뉴 서랍을 닫는다. */ onClose?: () => void }): ReactNode {
  const [savedOrder, saveNavOrder] = usePersisted(navOrderStore);
  const navOrder = savedOrder ?? DEFAULT_NAV_ORDER;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [draggedKey, setDraggedKey] = useState<SidebarKey | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<SidebarKey | null>(null);

  const user = useContext(SidebarUserContext);
  const recent = useContext(SidebarRecentContext);
  const allowedNav = NAV.filter((n) => (!n.adminOnly || user?.role === 'super_admin') && (!n.designOnly || canTrackProducts(user)));
  const visibleNav = navOrder.map((key) => allowedNav.find((n) => n.key === key)).filter((n): n is (typeof NAV)[number] => Boolean(n));
  const availableNav = allowedNav.filter((n) => !navOrder.includes(n.key));

  const moveNav = (key: SidebarKey, direction: -1 | 1) => {
    const from = navOrder.indexOf(key);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= navOrder.length) return;
    const next = [...navOrder];
    [next[from], next[to]] = [next[to], next[from]];
    saveNavOrder(next);
  };

  const reorderNav = (from: SidebarKey, to: SidebarKey) => {
    const fromIndex = navOrder.indexOf(from);
    const toIndex = navOrder.indexOf(to);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;

    const next = [...navOrder];
    next.splice(fromIndex, 1);
    next.splice(toIndex, 0, from);
    saveNavOrder(next);
  };

  const startDrag = (event: DragEvent<HTMLDivElement>, key: SidebarKey) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', key);
    setDraggedKey(key);
  };

  const dragOver = (event: DragEvent<HTMLDivElement>, key: SidebarKey) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (key !== draggedKey) setDropTargetKey(key);
  };

  const drop = (event: DragEvent<HTMLDivElement>, target: SidebarKey) => {
    event.preventDefault();
    const source = isSidebarKey(event.dataTransfer.getData('text/plain'))
      ? event.dataTransfer.getData('text/plain') as SidebarKey
      : draggedKey;
    if (source) reorderNav(source, target);
    setDraggedKey(null);
    setDropTargetKey(null);
  };

  const removeNav = (key: SidebarKey) => {
    if (navOrder.length <= MIN_VISIBLE) return;
    saveNavOrder(navOrder.filter((item) => item !== key));
  };

  const addNav = (key: SidebarKey) => {
    if (!navOrder.includes(key)) saveNavOrder([...navOrder, key]);
  };

  const resetNav = () => {
    saveNavOrder(null);
    try {
      window.localStorage.removeItem(HIDDEN_NAV_KEY);
    } catch {
      // localStorage를 쓸 수 없는 환경에서는 세션 동안만 반영한다.
    }
  };

  return (
    <aside className={`${SIDEBAR_FRAME} ${className}`} data-name="Sidebar">
      <SidebarLogo />
      <SidebarNav>
        {visibleNav.map((n) => (
          <SidebarNavLink key={n.key} href={n.href} icon={`${A}/${n.icon}.svg`} iconSize={n.size} label={n.label} active={n.key === active} badge={n.badge} />
        ))}
      </SidebarNav>
      <div className="min-h-[5px] flex-1" />
      <div className="flex min-h-0 shrink flex-col gap-[4px] overflow-y-auto px-[10px]">
        <p className="text-base font-bold text-fg-secondary">최근</p>
        <div className="flex flex-col">
          {recent.map((r) => {
            const inner = (
              <>
                <img alt="" src={`${A}/${r.dot}.svg`} className="size-[8px] shrink-0" />
                <span title={r.name} className="truncate whitespace-nowrap text-base font-medium text-fg-secondary">{r.name}</span>
                {r.start && <span className="shrink-0 whitespace-nowrap rounded-sm bg-brand-tint px-[5px] py-px text-2xs font-semibold text-brand">{dDayOf(r.start, r.end)}</span>}
              </>
            );
            return r.href ? (
              <a key={r.name} href={r.href} className="flex items-center h-[36px] gap-[11px] rounded-lg px-[10px] no-underline hover:bg-surface-chip">
                {inner}
              </a>
            ) : (
              <div key={r.name} className="flex items-center h-[36px] gap-[11px] rounded-lg px-[10px]">
                {inner}
              </div>
            );
          })}
          {!recent.length ? <p className="m-0 px-[10px] py-[4px] text-sm text-fg-tertiary">최근 행사가 없습니다.</p> : null}
        </div>
      </div>
      {/* 설치 안내 창이 서랍에 가리지 않게 누르면 서랍을 닫는다. */}
      <div onClick={onClose} className="hidden shrink-0 px-[14px] py-[10px] max-md:not-empty:flex">
        <TopbarInstall />
      </div>
      <div className="flex h-[52px] shrink-0 items-center gap-[10px] border-t border-solid border-border px-[14px]">
        {user ? (
          <button
            type="button"
            aria-label="내 프로필 보기"
            aria-haspopup="dialog"
            onClick={() => { onClose?.(); setProfileOpen(true); }}
            className="-ml-[4px] flex min-w-0 flex-1 items-center gap-[10px] rounded-sm p-[4px] text-left hover:bg-surface-chip"
          >
            <span aria-hidden="true" className="flex size-[24px] shrink-0 items-center justify-center rounded-md bg-brand-tint text-2xs font-semibold text-brand">
              {Array.from(user.name)[0] ?? ''}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg" title={user.jobTitle ? `${user.name} · ${user.jobTitle}` : user.name}>{user.name}</span>
          </button>
        ) : null}
        <button
          type="button"
          aria-label="사이드탭 구성 수정"
          aria-haspopup="dialog"
          onClick={() => { onClose?.(); setSettingsOpen(true); }}
          className="flex h-[26px] items-center gap-[3px] rounded-sm px-[4px] text-2xs font-medium text-fg-secondary hover:bg-surface-chip"
        >
          <img alt="" src={`${A}/settings.svg`} className="size-[15px]" />
          <span>구성 수정</span>
        </button>
        <img alt="" src={`${A}/chevron.svg`} className="size-[13px]" />
      </div>
      {profileOpen && user ? createPortal(
        <Dialog onClose={() => setProfileOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="내 프로필"
            onClick={(e) => e.stopPropagation()}
            className="flex w-[280px] max-w-full flex-col gap-[16px] rounded-lg bg-surface p-[20px] shadow-card"
          >
            <div className="flex items-center gap-[12px]">
              <span aria-hidden="true" className="flex size-[44px] shrink-0 items-center justify-center rounded-lg bg-brand-tint text-lg font-semibold text-brand">
                {Array.from(user.name)[0] ?? ''}
              </span>
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-lg font-semibold text-fg">{user.name}</p>
                {user.jobTitle ? <p className="m-0 truncate text-base text-fg-secondary">{user.jobTitle}</p> : null}
              </div>
              <button type="button" onClick={() => setProfileOpen(false)} aria-label="프로필 닫기" className="flex size-[28px] shrink-0 items-center justify-center self-start rounded-sm text-lg text-fg-secondary hover:bg-surface-chip">
                ×
              </button>
            </div>
            <dl className="m-0 flex flex-col gap-[8px] text-base">
              <div className="flex gap-[12px]">
                <dt className="w-[40px] shrink-0 text-fg-tertiary">팀</dt>
                <dd className="m-0 min-w-0 flex-1 text-fg">{user.team ? (user.subTeam ? `${user.team} · ${user.subTeam}` : user.team) : '소속 정보 없음'}</dd>
              </div>
              {user.email ? (
                <div className="flex gap-[12px]">
                  <dt className="w-[40px] shrink-0 text-fg-tertiary">메일</dt>
                  <dd className="m-0 min-w-0 flex-1 break-all text-fg">{user.email}</dd>
                </div>
              ) : null}
            </dl>
            <a href="/connections" className="flex h-[36px] items-center justify-center rounded-md border border-solid border-border text-base font-medium text-fg no-underline hover:bg-surface-chip">AI 에이전트 연결</a>
          </div>
        </Dialog>
      , document.body) : null}
      {settingsOpen ? createPortal(
        <Dialog onClose={() => setSettingsOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="사이드탭 구성 수정"
            onClick={(e) => e.stopPropagation()}
            className="flex w-[420px] max-w-full flex-col gap-[16px] rounded-lg bg-surface p-[20px] shadow-card"
          >
            <div className="flex items-start gap-[12px]">
              <div className="flex-1">
                <h2 className="m-0 text-lg font-semibold text-fg">사이드탭 구성 수정</h2>
                <p className="m-0 mt-[4px] text-base text-fg-secondary">탭을 드래그해 순서를 바꾸고, 필요 없는 탭은 제거하거나 다시 추가할 수 있습니다.</p>
              </div>
              <button type="button" onClick={() => setSettingsOpen(false)} aria-label="구성 수정 닫기" className="flex size-[28px] items-center justify-center rounded-sm text-lg text-fg-secondary hover:bg-surface-chip">
                ×
              </button>
            </div>
            <section aria-labelledby="visible-tabs-title" className="flex flex-col gap-[6px]">
              <div className="flex items-center">
                <h3 id="visible-tabs-title" className="m-0 flex-1 text-base font-semibold text-fg">표시 중인 탭</h3>
                <span className="text-xs text-fg-tertiary">{visibleNav.length}개</span>
              </div>
              <div role="list" className="flex flex-col gap-[4px]">
                {visibleNav.map((n, index) => (
                  <div
                    key={n.key}
                    role="listitem"
                    draggable
                    aria-grabbed={draggedKey === n.key}
                    onDragStart={(event) => startDrag(event, n.key)}
                    onDragOver={(event) => dragOver(event, n.key)}
                    onDrop={(event) => drop(event, n.key)}
                    onDragEnd={() => { setDraggedKey(null); setDropTargetKey(null); }}
                    className={`flex min-h-[38px] items-center gap-[8px] rounded-md border px-[8px] transition-colors ${
                      draggedKey === n.key ? 'cursor-grabbing border-brand bg-brand-tint opacity-60' : 'cursor-grab border-border'
                    } ${dropTargetKey === n.key ? 'border-brand bg-brand-tint' : ''}`}
                  >
                    <span aria-hidden="true" className="text-base leading-none text-fg-tertiary">⠿</span>
                    <img alt="" src={`${A}/${n.icon}.svg`} style={{ width: n.size, height: n.size }} />
                    <span className="flex-1 whitespace-nowrap text-base text-fg">{n.label}</span>
                    <button type="button" onClick={() => moveNav(n.key, -1)} disabled={index === 0} aria-label={`${n.label} 탭 위로 이동`} className="flex size-[26px] items-center justify-center rounded-sm text-base text-fg-secondary hover:bg-surface-chip disabled:cursor-not-allowed disabled:opacity-30">↑</button>
                    <button type="button" onClick={() => moveNav(n.key, 1)} disabled={index === visibleNav.length - 1} aria-label={`${n.label} 탭 아래로 이동`} className="flex size-[26px] items-center justify-center rounded-sm text-base text-fg-secondary hover:bg-surface-chip disabled:cursor-not-allowed disabled:opacity-30">↓</button>
                    <button type="button" onClick={() => removeNav(n.key)} disabled={visibleNav.length <= MIN_VISIBLE} aria-label={`${n.label} 탭 제거`} className="flex h-[26px] items-center rounded-sm px-[6px] text-xs text-error-delay hover:bg-error-bg disabled:cursor-not-allowed disabled:opacity-30">제거</button>
                  </div>
                ))}
              </div>
              {visibleNav.length <= MIN_VISIBLE ? <p className="m-0 text-xs text-fg-tertiary">사이드바에는 최소 한 개의 탭이 필요합니다.</p> : null}
            </section>
            <section aria-labelledby="available-tabs-title" className="flex flex-col gap-[6px]">
              <h3 id="available-tabs-title" className="m-0 text-base font-semibold text-fg">추가할 수 있는 탭</h3>
              {availableNav.length ? (
                <div className="flex flex-col gap-[4px]">
                  {availableNav.map((n) => (
                    <div key={n.key} className="flex min-h-[36px] items-center gap-[8px] rounded-md bg-surface-sunken px-[8px]">
                      <img alt="" src={`${A}/${n.icon}.svg`} style={{ width: n.size, height: n.size }} />
                      <span className="flex-1 whitespace-nowrap text-base text-fg">{n.label}</span>
                      <button type="button" onClick={() => addNav(n.key)} className="rounded-sm border border-border bg-surface px-[8px] py-[3px] text-xs font-medium text-fg hover:bg-surface-chip">+ 추가</button>
                    </div>
                  ))}
                </div>
              ) : <p className="m-0 text-xs text-fg-tertiary">추가할 수 있는 탭이 없습니다.</p>}
            </section>
            <div className="flex items-center justify-between border-t border-border pt-[12px]">
              <button type="button" onClick={resetNav} className="rounded-sm px-[6px] py-[5px] text-xs text-fg-secondary hover:bg-surface-chip">기본 구성으로 초기화</button>
              <button type="button" onClick={() => setSettingsOpen(false)} className="rounded-sm bg-brand px-[12px] py-[6px] text-xs font-semibold text-fg-inverse">완료</button>
            </div>
          </div>
        </Dialog>
      , document.body) : null}
    </aside>
  );
}

/** 앱 틀: 데스크톱은 왼쪽 고정 사이드바, 모바일은 머리글(메뉴·로고·검색)과 왼쪽에서 여는 메뉴 서랍이다. */
export function AppShell({ active, children }: { active: SidebarKey; children: ReactNode }): ReactNode {
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const menuButton = menuButtonRef.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    // 태블릿 회전처럼 데스크톱 폭이 되면 서랍이 사라지므로 스크롤 잠금도 푼다.
    const desktop = window.matchMedia('(min-width: 768px)');
    const onDesktop = () => { if (desktop.matches) setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    desktop.addEventListener('change', onDesktop);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
      desktop.removeEventListener('change', onDesktop);
      menuButton?.focus();
    };
  }, [menuOpen]);

  return (
    <SidebarToggleContext.Provider value={() => setSidebarHidden((v) => !v)}>
      <div className="flex min-h-screen w-full bg-surface max-md:flex-col">
        <header className="sticky top-0 z-30 hidden h-[52px] shrink-0 items-center gap-[4px] border-b border-solid border-border bg-surface px-[6px] max-md:flex">
          <button
            ref={menuButtonRef}
            type="button"
            aria-label="메뉴 열기"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
            className="flex size-[44px] shrink-0 items-center justify-center rounded-sm text-fg hover:bg-surface-chip"
          >
            <svg viewBox="0 0 20 20" fill="none" className="size-[20px]" aria-hidden="true">
              <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          <a href="/" aria-label="행사 홈" className="flex h-[44px] items-center">
            <img alt="mice planner" src="/assets/mice-planner-logo.png" className="block h-[11px] w-[116px] object-contain brightness-0" />
          </a>
          <div className="h-px min-w-px flex-1" />
          <TopbarSearch iconOnly />
        </header>
        {menuOpen ? <div aria-hidden="true" onClick={() => setMenuOpen(false)} className="fixed inset-0 z-[60] bg-black/30 md:hidden" /> : null}
        <div
          className={`sticky top-0 h-screen shrink-0 self-start max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-[60] max-md:h-dvh max-md:w-[280px] max-md:max-w-[85vw] max-md:duration-200 motion-reduce:transition-none ${
            // 열 때 visibility까지 전환하면 아직 숨은 상태라 닫기 버튼에 포커스가 가지 않는다.
            menuOpen ? 'max-md:shadow-panel max-md:transition-[translate]' : 'max-md:invisible max-md:-translate-x-full max-md:transition-[translate,visibility]'
          } ${sidebarHidden ? 'hidden max-md:block' : ''}`}
        >
          <Sidebar active={active} onClose={() => setMenuOpen(false)} />
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="메뉴 닫기"
            onClick={() => setMenuOpen(false)}
            className="absolute right-[6px] top-[4px] hidden size-[44px] items-center justify-center rounded-sm text-xl text-fg-secondary hover:bg-surface-chip max-md:flex"
          >
            ×
          </button>
        </div>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </SidebarToggleContext.Provider>
  );
}
