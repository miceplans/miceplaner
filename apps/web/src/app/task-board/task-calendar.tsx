'use client';

import { useMemo } from 'react';
import { MonthCalendar, type CalendarEvent, type PersonalTodo } from '@miceplans/ui';
import { eventColor } from '../../lib/event-color';
import { calendarTasks, type Task } from './task-board-model';

/** 행사 없는 할 일의 막대 색. */
const NO_EVENT_COLOR = 'var(--color-fg-secondary)';

/** 할 일 캘린더 (명세 F-04). 할 일을 누르면 상세, 날짜를 누르면 그 날이 마감인 할 일 추가 창을 연다. */
export function TaskCalendar({ tasks, colorOf, todos, onOpen, onOpenTodos, onAdd }: {
  tasks: Task[];
  /** 행사 id별 저장된 색. */
  colorOf: ReadonlyMap<string, string | null>;
  todos: PersonalTodo[];
  onOpen: (taskId: string) => void;
  onOpenTodos: () => void;
  onAdd: (due: string) => void;
}) {
  const { dated, undated } = useMemo(() => calendarTasks(tasks), [tasks]);
  const bars = useMemo<CalendarEvent[]>(
    () => dated.map(({ task, start, end }) => ({
      id: task.id,
      title: `${task.title} · ${task.event}${task.who ? ` · ${task.who}` : ''}`,
      start,
      end,
      color: task.eventId ? eventColor(colorOf.get(task.eventId) ?? null, task.eventId) : NO_EVENT_COLOR,
    })),
    [dated, colorOf],
  );
  return (
    <div className="flex flex-1 flex-col gap-[12px] py-[24px]" role="tabpanel">
      <p className="m-0 px-[24px] text-sm text-fg-secondary">
        완료·취소되지 않은 할 일을 보여 줍니다. 날짜를 누르면 그 날 마감인 할 일을 추가합니다.{undated ? ` 날짜가 없는 할 일 ${undated}건은 목록에서 볼 수 있습니다.` : ''}
      </p>
      <MonthCalendar events={bars} todos={todos} showAll onEventSelect={onOpen} onTodoSelect={onOpenTodos} onDaySelect={onAdd} />
    </div>
  );
}
