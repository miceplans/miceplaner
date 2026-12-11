'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, DatePicker, Input, Select } from '@miceplans/ui';
import type { Column, EventOption, TaskFormValues } from './task-board-model';

export function TaskDialog({
  mode,
  columns,
  events,
  assignees,
  initial,
  defaultStatus = '할 일',
  defaultEvent,
  onCancel,
  onSubmit,
  onEventChange,
  eventLabel,
}: {
  mode: 'add' | 'edit';
  columns: Column[];
  events: EventOption[];
  assignees: string[];
  initial?: TaskFormValues;
  defaultStatus?: string;
  defaultEvent: string;
  onCancel: () => void;
  onSubmit: (values: TaskFormValues) => void | Promise<void>;
  /** 고른 행사가 바뀌면 알린다. 담당자 후보는 그 행사의 멤버다. */
  onEventChange?: (eventId: string) => void;
  /** 고를 수 있는 목록에 없는 행사(수정 중인 할 일의 행사)의 이름. */
  eventLabel?: string;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [event, setEvent] = useState(initial?.event ?? defaultEvent);
  const [schedule, setSchedule] = useState(initial?.schedule ?? '');
  const [due, setDue] = useState(initial?.due ?? '');
  const [who, setWho] = useState(initial?.who ?? '');
  const [status, setStatus] = useState(initial?.status ?? defaultStatus);
  useEffect(() => {
    onEventChange?.(event);
  }, [event, onEventChange]);
  const label = 'flex flex-col gap-[4px] text-sm text-fg-secondary';
  const [saving, setSaving] = useState(false);
  const canSubmit = !!title.trim() && !!event && !saving;
  return (
    <Dialog onClose={onCancel}>
      <form
        role="dialog"
        aria-label={mode === 'add' ? 'Task 추가' : 'Task 수정'}
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!canSubmit) return;
          setSaving(true);
          try {
            await onSubmit({
              title: title.trim(),
              event,
              schedule: schedule.trim() || '일정 미지정',
              due: due || null,
              who,
              status,
            });
          } finally {
            setSaving(false);
          }
        }}
        className="flex w-[420px] max-w-full flex-col gap-[14px] rounded-lg bg-surface p-[20px] shadow-card"
      >
        <h2 className="m-0 text-lg font-semibold text-fg">{mode === 'add' ? 'Task 추가' : 'Task 수정'}</h2>
        <label className={label}>
          제목
          <Input autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} className="w-full" />
        </label>
        <div className="flex gap-[12px]">
          <label className={`${label} flex-1`}>
            상태
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full">
              {columns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </label>
          <label className={`${label} flex-1`}>
            행사
            {/* 수정할 때는 행사를 옮기지 않는다(서버도 행사 이동을 받지 않는다). */}
            <Select value={event} onChange={(e) => setEvent(e.target.value)} disabled={mode === 'edit'} className="w-full">
              {!events.some((e) => e.id === event) && event ? <option value={event}>{eventLabel ?? event}</option> : null}
              {events.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </Select>
          </label>
        </div>
        <label className={label}>
          일정
          {/* 할 일은 스케줄 아래에 있으므로 일정은 추가할 때만 고른다. 같은 이름의 스케줄이 없으면 새로 만든다. */}
          <Input value={schedule} onChange={(e) => setSchedule(e.target.value)} disabled={mode === 'edit'} className="w-full" />
        </label>
        <div className="flex gap-[12px]">
          <label className={`${label} flex-1`}>
            마감일
            <div className="relative">
              <DatePicker value={due} onChange={setDue} className="w-full" />
              {due ? (
                <button
                  type="button"
                  onClick={() => setDue('')}
                  className="absolute top-1/2 right-[8px] -translate-y-1/2 text-2xs whitespace-nowrap text-fg-secondary hover:text-fg"
                >
                  지우기
                </button>
              ) : null}
            </div>
          </label>
          <label className={`${label} flex-1`}>
            담당자
            <Select value={who} onChange={(e) => setWho(e.target.value)} className="w-full">
              <option value="">미배정</option>
              {who && !assignees.includes(who) ? <option value={who}>{who}</option> : null}
              {assignees.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </Select>
          </label>
        </div>
        <div className="flex justify-end gap-[8px]">
          <Button variant="secondary" onClick={onCancel}>
            취소
          </Button>
          <Button type="submit" disabled={!canSubmit}>{saving ? '저장 중…' : mode === 'add' ? '추가' : '저장'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
