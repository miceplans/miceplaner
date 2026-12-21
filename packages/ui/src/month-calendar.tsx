'use client';

import { useState, type MouseEvent, type ReactNode } from 'react';
import { agendaDate, monthAgenda, type AgendaItem } from './month-agenda';
import { SidePeekPanel } from './side-peek';
import { type SidePeekStore } from './side-peek-base';
import { type PersonalTodo } from './personal-todo';

const A = '/assets/schedule';

/* ---------- 월간 캘린더 ---------- */

export type ChipKey = 'invite' | 'design' | 'brochure' | 'ai' | 'rehearsal' | 'kimes' | 'kimesHome' | 'designProduction' | 'videoProduction';

export const CHIPS: Record<ChipKey, { label: string; bg: string; fg: string; dot: string; /** 밝은 배경 칩(어두운 빗금 적용) */ light?: boolean }> = {
  invite: { label: '일정', bg: 'bg-surface-chip', fg: 'text-fg-secondary', dot: '9cd3e', light: true },
  design: { label: '일정', bg: 'bg-surface-chip', fg: 'text-fg-secondary', dot: '9cd3e', light: true },
  kimesHome: { label: '일정', bg: 'bg-surface-chip', fg: 'text-fg-secondary', dot: '9cd3e', light: true },
  brochure: { label: '일정', bg: 'bg-warning-hold', fg: 'text-fg-inverse', dot: 'e2e7c' },
  ai: { label: '일정', bg: 'bg-brand-pink-strong', fg: 'text-fg-inverse', dot: 'e2e7c' },
  rehearsal: { label: '리허설', bg: 'bg-error-brand', fg: 'text-fg-inverse', dot: 'e2e7c' },
  kimes: { label: '일정', bg: 'bg-error-brand', fg: 'text-fg-inverse', dot: 'e2e7c' },
  designProduction: { label: '디자인 제작물', bg: 'bg-info', fg: 'text-fg-inverse', dot: 'e2e7c' },
  videoProduction: { label: '영상 제작물', bg: 'bg-error-brand', fg: 'text-fg-inverse', dot: 'e2e7c' },
};

export type CalCell = { d?: number; today?: boolean; chips?: ChipKey[] };

/** 연·월의 달력 그리드를 만든다. 주는 일요일 시작이고 앞뒤 빈 칸은 빈 셀로 채운다. 오늘 날짜면 today를 표시한다. */
export function buildMonthWeeks(year: number, month: number, today = new Date()): CalCell[][] {
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const isToday = (d: number) => year === today.getFullYear() && month === today.getMonth() + 1 && d === today.getDate();
  const cells: CalCell[] = [
    ...Array<CalCell>(firstWeekday).fill({}),
    ...Array.from({ length: daysInMonth }, (_, i): CalCell => ({ d: i + 1, today: isToday(i + 1) })),
  ];
  while (cells.length % 7) cells.push({});
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** 이전/다음 달 커서를 구한다. */
export function shiftMonth(cursor: { year: number; month: number }, delta: number): { year: number; month: number } {
  const d = new Date(cursor.year, cursor.month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 한 주 칸(102px)에 들어가는 항목 줄 수 */
const MAX_LANES = 2;

type Segment = { k: ChipKey; start: number; end: number; lane: number; contFrom: boolean; contTo: boolean };
type TodoBarSeg = { kind: 'todoBar'; todo: PersonalTodo; start: number; end: number; lane: number; contFrom: boolean; contTo: boolean };
type TodoDotSeg = { kind: 'todoDot'; todo: PersonalTodo; start: number; end: number; lane: number };
type EventBarSeg = { kind: 'eventBar'; event: CalendarEvent; start: number; end: number; lane: number; contFrom: boolean; contTo: boolean };
type LaneEntry = ({ kind: 'chip' } & Segment) | TodoBarSeg | TodoDotSeg | EventBarSeg;

/**
 * 월간 캘린더에 기간 막대로 표시할 항목. 날짜는 YYYY-MM-DD이고 end는 종료일(포함)이다.
 */
export type CalendarEvent = { id: string; title: string; start: string; end: string; color?: string | null; href?: string };

/**
 * 한 주의 레인 항목을 모은다. 행사 칩의 연속 날짜, 기간이 있는 내 할 일(빗금 바), 마감일만 있는 내 할 일(빗금 동그라미)을
 * 하나의 목록으로 겹치지 않게 줄(lane)을 배정한다.
 */
function buildLaneEntries(
  week: CalCell[],
  prevWeek: CalCell[] | undefined,
  nextWeek: CalCell[] | undefined,
  todos: PersonalTodo[],
  cursor: { year: number; month: number },
  events: CalendarEvent[] = [],
): LaneEntry[] {
  const has = (cell: CalCell | undefined, k: ChipKey) => !!cell?.chips?.includes(k);
  const keys: ChipKey[] = [];
  week.forEach((cell) => cell.chips?.forEach((k) => { if (!keys.includes(k)) keys.push(k); }));
  const raw: ((Omit<Segment, 'lane'> & { kind: 'chip' }) | Omit<TodoBarSeg, 'lane'> | Omit<TodoDotSeg, 'lane'> | Omit<EventBarSeg, 'lane'>)[] = [];
  for (const k of keys) {
    let i = 0;
    while (i < 7) {
      if (!has(week[i], k)) { i++; continue; }
      let j = i;
      while (j + 1 < 7 && has(week[j + 1], k)) j++;
      raw.push({
        kind: 'chip',
        k,
        start: i,
        end: j,
        contFrom: i === 0 ? has(prevWeek?.[6], k) : false,
        contTo: j === 6 ? has(nextWeek?.[0], k) : false,
      });
      i = j + 1;
    }
  }
  // 할 일 날짜는 YYYY-MM-DD라 표시 중인 연·월의 날짜로 바꿔 비교한다(빈 칸은 undefined).
  const ym = `${cursor.year}-${String(cursor.month).padStart(2, '0')}`;
  const isoOf = (cell: CalCell | undefined) => (cell?.d === undefined ? undefined : `${ym}-${String(cell.d).padStart(2, '0')}`);
  // 행사 기간은 한 주 안에서 이어진 날짜를 하나의 막대로 묶는다. 주를 넘기면 이어지는 쪽 모서리를 평평하게 그린다.
  for (const event of events) {
    const end = event.end < event.start ? event.start : event.end;
    const inRange = (iso: string | undefined) => iso !== undefined && iso >= event.start && iso <= end;
    let i = 0;
    while (i < 7) {
      if (!inRange(isoOf(week[i]))) { i++; continue; }
      let j = i;
      while (j + 1 < 7 && inRange(isoOf(week[j + 1]))) j++;
      raw.push({
        kind: 'eventBar',
        event,
        start: i,
        end: j,
        contFrom: i === 0 ? inRange(isoOf(prevWeek?.[6])) : false,
        contTo: j === 6 ? inRange(isoOf(nextWeek?.[0])) : false,
      });
      i = j + 1;
    }
  }
  for (const todo of todos) {
    if (todo.start !== undefined && todo.end !== undefined) {
      const { start, end } = todo;
      const inRange = (iso: string | undefined) => iso !== undefined && iso >= start && iso <= end;
      let i = 0;
      while (i < 7) {
        if (!inRange(isoOf(week[i]))) { i++; continue; }
        let j = i;
        while (j + 1 < 7 && inRange(isoOf(week[j + 1]))) j++;
        raw.push({
          kind: 'todoBar',
          todo,
          start: i,
          end: j,
          contFrom: i === 0 ? inRange(isoOf(prevWeek?.[6])) : false,
          contTo: j === 6 ? inRange(isoOf(nextWeek?.[0])) : false,
        });
        i = j + 1;
      }
    } else if (todo.due !== undefined) {
      const idx = week.findIndex((cell) => isoOf(cell) === todo.due);
      if (idx >= 0) raw.push({ kind: 'todoDot', todo, start: idx, end: idx });
    }
  }
  raw.sort((x, y) => x.start - y.start || y.end - x.end);
  const laneEnd: number[] = [];
  return raw.map((seg) => {
    let lane = laneEnd.findIndex((e) => e < seg.start);
    if (lane === -1) lane = laneEnd.length;
    laneEnd[lane] = seg.end;
    return { ...seg, lane } as LaneEntry;
  });
}

function Bar({ seg, striped, onClick }: { seg: Segment; striped?: boolean; onClick: (e: MouseEvent<HTMLButtonElement>) => void }): ReactNode {
  const ch = CHIPS[seg.k];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ch.label}
      title={ch.label}
      style={{ gridColumn: `${seg.start + 1} / ${seg.end + 2}`, gridRow: seg.lane + 1 }}
      className={`pointer-events-auto flex h-[20px] min-w-0 cursor-pointer items-center gap-[4px] px-[6px] text-2xs font-medium hover:opacity-80 ${ch.bg} ${ch.fg} ${
        striped ? (ch.light ? 'bg-stripes-dark' : 'bg-stripes') : ''
      } ${
        seg.contFrom ? 'ml-0 rounded-l-none' : 'ml-[4px] rounded-l-xs'
      } ${seg.contTo ? 'mr-0 rounded-r-none' : 'mr-[4px] rounded-r-xs'}`}
    >
      {seg.contFrom ? null : <img alt="" src={`${A}/${ch.dot}.svg`} className="size-[5px] shrink-0" />}
      <span className="truncate whitespace-nowrap">{seg.contFrom ? '' : ch.label}</span>
    </button>
  );
}

/** 빗금 동그라미 표시 마커 */
function TodoStripeDot(): ReactNode {
  return <span aria-hidden className="size-[7px] shrink-0 rounded-full bg-surface-chip bg-stripes-dark ring-1 ring-border-strong" />;
}

/** 기간이 있는 내 할 일: 항상 빗금을 입힌 바로 표시한다 */
function TodoBar({ seg, onClick }: { seg: TodoBarSeg; onClick: (e: MouseEvent<HTMLButtonElement>) => void }): ReactNode {
  const done = !!seg.todo.done;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={seg.todo.title}
      title={seg.todo.title}
      style={{ gridColumn: `${seg.start + 1} / ${seg.end + 2}`, gridRow: seg.lane + 1 }}
      className={`pointer-events-auto flex h-[20px] min-w-0 cursor-pointer items-center gap-[4px] bg-surface-chip bg-stripes-dark px-[6px] text-2xs font-medium text-fg-secondary hover:opacity-80 ${
        seg.contFrom ? 'ml-0 rounded-l-none' : 'ml-[4px] rounded-l-xs'
      } ${seg.contTo ? 'mr-0 rounded-r-none' : 'mr-[4px] rounded-r-xs'} ${done ? 'opacity-60' : ''}`}
    >
      {seg.contFrom ? null : <TodoStripeDot />}
      <span className={`truncate whitespace-nowrap ${done ? 'line-through' : ''}`}>{seg.contFrom ? '' : seg.todo.title}</span>
    </button>
  );
}

/** 행사 기간 막대: 행사 색으로 칠하고, 링크가 있으면 행사 상세로 이동한다. onSelect가 있으면 이동하지 않고 그 항목을 알린다. */
function EventBar({ seg, onSelect }: { seg: EventBarSeg; onSelect?: (id: string) => void }): ReactNode {
  const { event } = seg;
  const color = event.color ?? null;
  const tone = `font-semibold text-fg-inverse ${color ? '' : 'bg-brand-pink'}`;
  const style = { gridColumn: `${seg.start + 1} / ${seg.end + 2}`, gridRow: seg.lane + 1, backgroundColor: color ?? undefined };
  const className = `pointer-events-auto flex h-[20px] min-w-0 cursor-pointer items-center px-[6px] text-2xs no-underline hover:opacity-80 ${tone} ${
        seg.contFrom ? 'ml-0 rounded-l-none' : 'ml-[4px] rounded-l-xs'
      } ${seg.contTo ? 'mr-0 rounded-r-none' : 'mr-[4px] rounded-r-xs'}`;
  const label = <span className="truncate whitespace-nowrap">{event.title}</span>;
  if (onSelect) {
    return (
      <button type="button" aria-haspopup="dialog" onClick={(e) => { e.stopPropagation(); onSelect(event.id); }} title={event.title} style={style} className={className}>
        {label}
      </button>
    );
  }
  return (
    <a href={event.href} onClick={(e) => e.stopPropagation()} aria-label={event.title} title={event.title} style={style} className={className}>
      {label}
    </a>
  );
}

/** 마감일만 있는 내 할 일: 바 배경 없이 빗금 동그라미와 제목만 표시한다 */
function TodoDot({ seg, onClick }: { seg: TodoDotSeg; onClick: (e: MouseEvent<HTMLButtonElement>) => void }): ReactNode {
  const done = !!seg.todo.done;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={seg.todo.title}
      title={seg.todo.title}
      style={{ gridColumn: `${seg.start + 1} / ${seg.end + 2}`, gridRow: seg.lane + 1 }}
      className={`pointer-events-auto flex h-[20px] min-w-0 cursor-pointer items-center gap-[4px] px-[6px] text-2xs font-medium text-fg-secondary hover:bg-surface-muted ${done ? 'opacity-60' : ''}`}
    >
      <TodoStripeDot />
      <span className={`truncate whitespace-nowrap ${done ? 'line-through' : ''}`}>{seg.todo.title}</span>
    </button>
  );
}

export function MonthCalendar({
  headerAddon,
  gridGap = 24,
  thickRows = [3],
  firstRowTopBorder = true,
  padX = 24,
  personal = false,
  todos = [],
  events = [],
  initialMonth,
  onMonthChange,
  peekMembers = [],
  peekStore,
  showAll = false,
  onEventSelect,
  onTodoSelect,
  onDaySelect,
}: {
  /** 월 제목 옆에 표시할 보기 전환 등 보조 컨트롤 */
  headerAddon?: ReactNode;
  gridGap?: number;
  /** 아래 경계선이 이중으로 보이는 주(0부터) */
  thickRows?: number[];
  firstRowTopBorder?: boolean;
  /** 그리드 좌우 여백(px) */
  padX?: number;
  /** 개인 일정(내 일정) 모드: 칩 배경에 빗금을 입힌다 */
  personal?: boolean;
  /** 달력에 함께 표시할 내 할 일. 기간이 있으면 빗금 바, 마감일만 있으면 빗금 동그라미 항목으로 표시한다 */
  todos?: PersonalTodo[];
  /** 달력에 기간 막대로 표시할 행사 */
  events?: CalendarEvent[];
  /** 처음에 표시할 월. 없으면 이번 달이다. 이전/다음 달 버튼으로 월을 옮긴다. */
  initialMonth?: { year: number; month: number };
  /** 이전/다음 달로 월을 옮길 때마다 호출한다. 새로고침 후에도 커서 월을 유지하는 저장에 쓴다. */
  onMonthChange?: (cursor: { year: number; month: number }) => void;
  /** 일정 상세 패널에서 담당자로 지정할 수 있는 인력 이름 */
  peekMembers?: string[];
  /** 일정 상세 패널 내용 저장소(서버). 없으면 저장하지 않는다. */
  peekStore?: SidePeekStore;
  /** 항목을 +N으로 접지 않고 그 주의 높이를 늘려 모두 보여 준다 */
  showAll?: boolean;
  /** 막대를 눌렀을 때. 없으면 막대의 링크로 이동한다 */
  onEventSelect?: (id: string) => void;
  /** 내 할 일을 눌렀을 때. 없으면 일정 상세 패널을 연다 */
  onTodoSelect?: (id: string) => void;
  /** 날짜 칸(YYYY-MM-DD)을 눌렀을 때. 없으면 일정 상세 패널을 연다 */
  onDaySelect?: (date: string) => void;
}): ReactNode {
  const [cursor, setCursor] = useState(() => initialMonth ?? (() => { const n = new Date(); return { year: n.getFullYear(), month: n.getMonth() + 1 }; })());
  const weeks = buildMonthWeeks(cursor.year, cursor.month);
  const title = `${cursor.year}년 ${cursor.month}월`;
  const last = weeks.length - 1;
  const [peek, setPeek] = useState<{ title: string; date: string; day: number; key: string } | null>(null);
  /** 날짜 패널은 day:YYYY-MM-DD, 그 날의 항목 패널은 뒤에 항목 제목을 붙인다. */
  const peekKey = (day: number, item?: string) =>
    `day:${cursor.year}-${String(cursor.month).padStart(2, '0')}-${String(day).padStart(2, '0')}${item ? `:${item}` : ''}`;
  const moveMonth = (delta: number) => {
    const next = shiftMonth(cursor, delta);
    setCursor(next);
    onMonthChange?.(next);
  };
  return (
    <div className="flex w-full flex-col items-center" style={{ gap: gridGap }}>
      {peek ? <SidePeekPanel title={peek.title} date={peek.date} agenda={[]} members={peekMembers} storageKey={peek.key} store={peekStore} onClose={() => setPeek(null)} /> : null}
      <div className="flex shrink-0 items-center gap-[17.895px] max-md:w-full max-md:gap-[4px] max-md:px-[12px]">
        <button type="button" aria-label="이전 달" onClick={() => moveMonth(-1)} className="size-[26.842px] rounded-sm hover:bg-surface-chip max-md:size-[40px] max-md:shrink-0 max-md:p-[10px]">
          <img alt="" src={`${A}/4f176.svg`} className="size-full" />
        </button>
        <p className="whitespace-nowrap text-3xl font-semibold text-fg max-md:text-xl">{title}</p>
        <button type="button" aria-label="다음 달" onClick={() => moveMonth(1)} className="size-[26.842px] rounded-sm hover:bg-surface-chip max-md:size-[40px] max-md:shrink-0 max-md:p-[10px]">
          <img alt="" src={`${A}/2e379.svg`} className="size-full" />
        </button>
        {headerAddon ? <div className="contents max-md:ml-auto max-md:block">{headerAddon}</div> : null}
      </div>
      <div className="flex w-full flex-1 flex-col items-center overflow-x-auto pb-[24px] max-md:px-[12px]! max-md:pb-0" style={{ paddingInline: padX }}>
        <div className="flex h-[32px] w-full shrink-0 items-start bg-surface">
          {WEEKDAYS.map((w) => (
            <div key={w} className="flex h-full flex-1 items-center justify-center text-xs font-medium text-fg-tertiary">
              {w}
            </div>
          ))}
        </div>
        {weeks.map((week, wi) => {
          const entries = buildLaneEntries(week, weeks[wi - 1], weeks[wi + 1], todos, cursor, events);
          // 칸 높이에 들어가는 줄까지만 그리고, 넘친 항목 수는 날짜 옆에 +N으로 알린다.
          const maxLanes = showAll ? Infinity : MAX_LANES;
          const laneCount = Math.max(MAX_LANES, ...entries.map((e) => e.lane + 1));
          const hiddenByDay = Array.from({ length: 7 }, (_, ci) =>
            entries.filter((e) => e.lane >= maxLanes && e.start <= ci && e.end >= ci).length,
          );
          return (
          <div
            key={wi}
            style={{ height: showAll ? 54 + laneCount * 24 : 102 }}
            className={`relative grid w-full shrink-0 grid-cols-7 items-start border-b border-solid border-border-strong ${
              wi === last ? 'rounded-b-md' : ''
            }`}
          >
            {week.map((cell, ci) => {
              const border = [
                'border-r border-solid border-border-soft',
                ci === 0 ? 'border-l' : '',
                wi === 0 && firstRowTopBorder ? 'border-t' : '',
                thickRows.includes(wi) ? 'border-b' : '',
                wi === last && ci === 0 ? 'rounded-bl-md' : '',
                wi === last && ci === 6 ? 'rounded-br-md' : '',
              ].join(' ');
              return (
                <div
                  key={ci}
                  onClick={cell.d === undefined ? undefined : () => onDaySelect ? onDaySelect(peekKey(cell.d!).slice(4)) : setPeek({ title: `${cell.d}일 일정`, date: `${title} ${cell.d}일`, day: cell.d!, key: peekKey(cell.d!) })}
                  className={`relative flex h-full flex-col items-start gap-[4px] px-[8px] pb-[6px] pt-[8px] max-md:px-[4px] ${cell.d === undefined ? '' : 'cursor-pointer hover:bg-surface-muted'} ${
                    cell.d === undefined ? 'bg-surface-subtle' : 'bg-surface'
                  } ${border}`}
                >
                  {cell.today ? (
                    <span className="flex shrink-0 items-center gap-[4px]">
                      <span className="flex size-[22px] items-center justify-center rounded-lg bg-brand text-xs font-semibold text-fg-inverse">
                        {cell.d}
                      </span>
                      <span className="text-2xs font-medium text-fg-tertiary max-md:hidden">({WEEKDAYS[ci]})</span>
                    </span>
                  ) : cell.d !== undefined ? (
                    <span className="shrink-0 whitespace-nowrap text-sm text-fg-secondary">
                      {cell.d} <span className="text-2xs text-fg-tertiary max-md:hidden">({WEEKDAYS[ci]})</span>
                    </span>
                  ) : null}
                  {hiddenByDay[ci] ? (
                    <span className="absolute right-[6px] top-[10px] max-md:right-[3px] text-2xs font-medium text-fg-tertiary">
                      +{hiddenByDay[ci]}
                    </span>
                  ) : null}
                </div>
              );
            })}
            <div className="pointer-events-none absolute inset-x-0 top-[38px] grid grid-cols-7 auto-rows-[20px] gap-y-[4px]">
              {entries.filter((entry) => entry.lane < maxLanes).map((entry) => {
                const day = week[entry.start].d!;
                const openPeek = (itemTitle: string, todoId?: string) => (e: MouseEvent<HTMLButtonElement>) => {
                  e.stopPropagation();
                  if (todoId && onTodoSelect) return onTodoSelect(todoId);
                  setPeek({ title: itemTitle, date: `${title} ${day}일`, day, key: peekKey(day, itemTitle) });
                };
                if (entry.kind === 'eventBar') {
                  return <EventBar key={`event-${entry.event.id}-${entry.start}`} seg={entry} onSelect={onEventSelect} />;
                }
                if (entry.kind === 'todoBar') {
                  return <TodoBar key={`todo-${entry.todo.id}-${entry.start}`} seg={entry} onClick={openPeek(entry.todo.title, entry.todo.id)} />;
                }
                if (entry.kind === 'todoDot') {
                  return <TodoDot key={`todo-${entry.todo.id}-${entry.start}`} seg={entry} onClick={openPeek(entry.todo.title, entry.todo.id)} />;
                }
                return (
                  <Bar
                    key={`${entry.k}-${entry.start}`}
                    seg={entry}
                    striped={personal}
                    onClick={openPeek(CHIPS[entry.k].label)}
                  />
                );
              })}
            </div>
          </div>
          );
        })}
      </div>
      <MonthAgenda
        items={monthAgenda(cursor, events, todos)}
        onEventSelect={onEventSelect}
        onTodo={(todo, start) => {
          if (onTodoSelect) return onTodoSelect(todo.id);
          // 지난달에 시작한 항목은 달력 칸과 같이 이 달 1일을 기준으로 연다.
          const day = start.slice(0, 7) === peekKey(1).slice(4, 11) ? Number(start.slice(8, 10)) : 1;
          setPeek({ title: todo.title, date: `${title} ${day}일`, day, key: peekKey(day, todo.title) });
        }}
      />
    </div>
  );
}

/** 모바일 전용 월 일정 목록. */
function MonthAgenda({ items, onEventSelect, onTodo }: { items: AgendaItem[]; onEventSelect?: (id: string) => void; onTodo: (todo: PersonalTodo, start: string) => void }): ReactNode {
  const row = 'flex min-h-[52px] w-full items-center gap-[10px] px-[14px] py-[8px] text-left no-underline';
  return (
    <section aria-label="이 달의 일정 목록" className="hidden w-full flex-col gap-[8px] px-[12px] pb-[96px] max-md:flex">
      <h2 className="m-0 text-md font-semibold text-fg">이 달의 일정 <span className="font-medium text-fg-tertiary">{items.length}</span></h2>
      {items.length ? (
        <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-lg border border-solid border-border p-0">
          {items.map((item) => {
            const body = (
              <>
                {item.event ? <span aria-hidden="true" style={{ backgroundColor: item.color ?? undefined }} className={`h-[32px] w-[4px] shrink-0 rounded-full ${item.color ? '' : 'bg-brand-pink'}`} /> : <span className="flex w-[4px] shrink-0 justify-center"><TodoStripeDot /></span>}
                <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                  <span title={item.title} className={`truncate text-base font-medium ${item.done ? 'text-fg-tertiary line-through' : 'text-fg'}`}>{item.title}</span>
                  <span className="text-xs text-fg-secondary">{item.start === item.end ? agendaDate(item.start) : `${agendaDate(item.start)} ~ ${agendaDate(item.end)}`}</span>
                </span>
              </>
            );
            const { event, todo } = item;
            return (
              <li key={item.key}>
                {event && !onEventSelect ? (
                  <a href={event.href} className={row}>{body}</a>
                ) : (
                  <button type="button" onClick={() => (event ? onEventSelect?.(event.id) : todo && onTodo(todo, item.start))} className={row}>{body}</button>
                )}
              </li>
            );
          })}
        </ul>
      ) : <p className="m-0 rounded-lg border border-solid border-border px-[14px] py-[16px] text-center text-sm text-fg-tertiary">이 달에는 일정이 없습니다.</p>}
    </section>
  );
}
