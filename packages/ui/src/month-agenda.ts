import type { CalendarEvent } from './month-calendar';
import type { PersonalTodo } from './personal-todo';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 좁은 칸의 막대에는 제목이 두 글자만 들어가므로, 모바일에서는 그 달의 항목을 달력 아래 목록으로도 보여 준다. */
export type AgendaItem = { key: string; title: string; start: string; end: string; color?: string | null; done?: boolean; event?: CalendarEvent; todo?: PersonalTodo };

/** 표시 중인 달과 겹치는 행사·할 일을 시작일 순으로 모은다. */
export function monthAgenda(cursor: { year: number; month: number }, events: CalendarEvent[], todos: PersonalTodo[]): AgendaItem[] {
  const ym = `${cursor.year}-${String(cursor.month).padStart(2, '0')}`;
  const items: AgendaItem[] = events.map((event) => ({ key: `event-${event.id}`, title: event.title, start: event.start, end: event.end < event.start ? event.start : event.end, color: event.color, event }));
  for (const todo of todos) {
    const start = todo.start ?? todo.due;
    const end = todo.end ?? todo.due;
    if (start !== undefined && end !== undefined) items.push({ key: `todo-${todo.id}`, title: todo.title, start, end, done: !!todo.done, todo });
  }
  return items
    .filter((item) => item.start.slice(0, 7) <= ym && item.end.slice(0, 7) >= ym)
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

/** 2026-12-23 → 12.23 (수) */
export function agendaDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${iso.slice(5, 7)}.${iso.slice(8, 10)} (${WEEKDAYS[new Date(y!, m! - 1, d!).getDay()]})`;
}
