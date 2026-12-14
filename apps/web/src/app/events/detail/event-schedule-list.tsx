'use client';

import { useContext, useState } from 'react';
import { ConfirmDialog, Input, Select } from '@miceplans/ui';

import { AssigneeBadge, EditableTitle, ItemAccessContext } from './event-checklist';
import { addRoot, assignItem, mayEditItem, mayToggleItem, removeItem, renameItem, toggleItem, type CheckItem } from './event-checklist-model';
import { matchPart, type PartFilter } from './event-parts';
import { DEFAULT_FILTER, applyFilter, isFilterActive, type ItemFilter } from './event-filter';

const A = '/assets/event-detail';

/** 스케줄 상태(완료/지연/예정) 표시. 스케줄 목록과 할 일 탭의 스케줄 헤더가 함께 쓴다. */
export function statusOf(item: CheckItem) {
  if (item.done) return { text: '완료', tone: 'text-fg-tertiary', dot: 'dot-done' };
  if (item.late) return { text: '지연', tone: 'text-error-delay', dot: 'dot-delay' };
  return { text: '예정', tone: 'text-scheduled', dot: 'dot-plan' };
}

/** 스케줄 탭의 평면 목록. 상태 점을 누르면 완료/예정이 바뀐다. 하위 항목은 할 일 탭에서 다룬다. */
export function ScheduleList({
  items,
  onChange,
  part = '전체',
  filter = DEFAULT_FILTER,
}: {
  items: CheckItem[];
  onChange: (next: (items: CheckItem[]) => CheckItem[]) => void;
  part?: PartFilter;
  filter?: ItemFilter;
}) {
  const access = useContext(ItemAccessContext);
  const { me, members } = access;
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState('');
  const [date, setDate] = useState('');
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(1);
  const [assignee, setAssignee] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const visible = applyFilter(matchPart(items, part), filter, me);
  const deletingItem = deletingId ? (visible.find((x) => x.id === deletingId) ?? null) : null;

  const submit = () => {
    const title = value.trim();
    if (title) onChange((list) => addRoot(list, title, me, { date, start, end, assignee }));
    setValue('');
    setDate('');
    setStart(0);
    setEnd(1);
    setAssignee('');
    setAdding(false);
  };

  const cancel = () => {
    setValue('');
    setDate('');
    setStart(0);
    setEnd(1);
    setAssignee('');
    setAdding(false);
  };

  return (
    <ul className="m-0 flex w-full list-none flex-col p-0 py-[8px]">
      {visible.map((item) => {
        const status = statusOf(item);
        return (
          <li key={item.id} className="group flex h-[36px] items-center gap-[10px]">
            <button
              type="button"
              aria-label={`${item.title} ${item.done ? '완료 취소' : '완료 표시'}`}
              disabled={!mayToggleItem(access, item)}
              title={mayToggleItem(access, item) ? undefined : access.canEdit === false ? '행사 멤버만 바꿀 수 있습니다' : '담당자만 완료할 수 있습니다'}
              onClick={() => onChange((list) => toggleItem(list, item.id, me, access.admin))}
              className="flex size-[16px] shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-40"
            >
              <img alt="" src={`${A}/${status.dot}.svg`} className="size-[7px]" />
            </button>
            <span className={`w-[24px] shrink-0 whitespace-nowrap text-xs ${status.tone}`}>{status.text}</span>
            <EditableTitle
              title={item.title}
              onSave={(title) => onChange((list) => renameItem(list, item.id, title, me, access.admin))}
              readOnly={!mayEditItem(access, item)}
              className="min-w-0 truncate text-md text-fg"
            />
            {item.part && (
              <span className="shrink-0 rounded-md bg-surface-chip px-[6px] py-px text-2xs font-semibold text-fg-secondary">{item.part}</span>
            )}
            <span className="min-w-px flex-1" />
            {mayEditItem(access, item) && <button
              type="button"
              aria-label={`${item.title} 삭제`}
              onClick={() => setDeletingId(item.id)}
              className="flex size-[20px] shrink-0 items-center justify-center rounded-md text-fg-tertiary opacity-0 hover:bg-surface-chip focus-visible:opacity-100 group-hover:opacity-100"
            >
              ×
            </button>}
            {item.date && (
              <span className="whitespace-nowrap text-base text-fg-secondary">
                {item.date}{item.start !== undefined && item.end !== undefined ? ` ${formatTime(item.start)}–${formatTime(item.end)}` : ''}
              </span>
            )}
            <AssigneeBadge item={item} onAssign={(a) => onChange((list) => assignItem(list, item.id, a, me, access.admin))} />
          </li>
        );
      })}
      {!visible.length && (
        <li className="flex h-[36px] items-center px-[17px] text-base text-fg-tertiary">{isFilterActive(filter) ? '조건에 맞는 항목이 없습니다.' : '해당 파트의 일정이 없습니다.'}</li>
      )}
      <li className="flex min-h-[36px] items-center px-[17px]">
        {adding ? (
          <div className="flex w-full flex-wrap items-center gap-[8px] py-[4px]">
            <Input
              autoFocus
              value={value}
              aria-label="새 일정 제목"
              placeholder="일정 제목"
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit();
                if (e.key === 'Escape') cancel();
              }}
              size="sm"
              className="min-w-[180px] flex-1"
            />
            <Input type="date" aria-label="새 일정 날짜" value={date} onChange={(e) => setDate(e.target.value)} size="sm" className="w-[150px]" />
            <Select
              aria-label="새 일정 시작 시간"
              value={String(start)}
              onChange={(e) => {
                const next = Number(e.target.value);
                setStart(next);
                if (end <= next) setEnd(Math.min(next + 1, 11));
              }}
              size="sm"
              className="w-[105px]"
              options={timeOptions(0, 10.5)}
            />
            <Select
              aria-label="새 일정 종료 시간"
              value={String(end)}
              onChange={(e) => setEnd(Number(e.target.value))}
              size="sm"
              className="w-[105px]"
              options={timeOptions(start + 0.5, 11)}
            />
            <Select aria-label="새 일정 담당자" value={assignee} onChange={(e) => setAssignee(e.target.value)} size="sm" className="w-[140px]">
              <option value="">담당자 없음</option>
              {members.map((member) => <option key={member} value={member}>{member}</option>)}
            </Select>
            <button type="button" onClick={submit} disabled={!value.trim()} className="h-[30px] rounded-md bg-brand px-[10px] text-xs font-semibold text-fg-inverse disabled:opacity-40">추가</button>
            <button type="button" onClick={cancel} className="h-[30px] rounded-md px-[8px] text-xs text-fg-secondary hover:bg-surface-chip">취소</button>
          </div>
        ) : access.canEdit !== false && (
          <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-[8px] text-[13px] text-fg-tertiary hover:text-fg-secondary">
            <img alt="" src={`${A}/plus-schedule.svg`} className="size-[14px]" />
            새 일정 추가
          </button>
        )}
      </li>
      {deletingItem && (
        <ConfirmDialog
          title={`'${deletingItem.title}'을(를) 삭제할까요?`}
          body="삭제한 일정은 복구할 수 없습니다."
          onClose={() => setDeletingId(null)}
          onConfirm={() => {
            onChange((list) => removeItem(list, deletingItem.id, me, access.admin));
            setDeletingId(null);
          }}
        />
      )}
    </ul>
  );
}

function formatTime(offset: number) {
  const totalMinutes = 9 * 60 + offset * 60;
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`;
}

function timeOptions(from: number, to: number) {
  return Array.from({ length: Math.floor((to - from) / 0.5) + 1 }, (_, index) => from + index * 0.5).map((value) => ({
    value: String(value),
    label: formatTime(value),
  }));
}
