'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { EventListItemDto } from '@miceplans/contracts';
import { Input, toast } from '@miceplans/ui';
import { ApiError } from '../lib/api';
import { getEventsGetQueryKey, getEventsListQueryKey, useEventsUpdate } from '../lib/api/generated/endpoints';
import { formatBudget, parseBudgetInput } from './event-budget-format';

/**
 * 행사 예산(`events.budget`, 원) 셀. 클릭하면 숫자 입력창이 열리고 저장 시 `PATCH /events/:id`로 반영한다.
 * 예산은 일반 필드라 마지막 저장 우선이며, 서버가 행사 멤버만 수정하게 막는다 (명세 3.2).
 */
export function BudgetCell({ eventId, budget, canEdit = true, className = '' }: { eventId: string; budget: number | null; canEdit?: boolean; className?: string }) {
  const queryClient = useQueryClient();
  const update = useEventsUpdate();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const label = budget === null ? '—' : `${formatBudget(budget)}원`;

  if (!canEdit) return <span className={`whitespace-nowrap ${budget === null ? 'text-fg-tertiary' : 'text-fg'} ${className}`}>{label}</span>;

  if (!editing) {
    return (
      <button
        type="button"
        title={budget === null ? '클릭해서 입력' : '클릭해서 수정'}
        onClick={(e) => {
          e.preventDefault();
          setDraft(budget === null ? '' : formatBudget(budget));
          setEditing(true);
        }}
        className={`whitespace-nowrap text-left text-base hover:underline ${budget === null ? 'text-fg-tertiary' : 'text-fg'} ${className}`}
      >
        {label}
      </button>
    );
  }

  const save = () => {
    setEditing(false);
    const next = parseBudgetInput(draft);
    if (next === budget) return;
    const patch = (prev: EventListItemDto | undefined) => (prev ? { ...prev, budget: next } : prev);
    update.mutate(
      { id: eventId, data: { budget: next } },
      {
        onSuccess: () => {
          // 목록·상세 캐시를 바로 바꿔 깜빡임 없이 보여 주고 서버 값으로 다시 맞춘다.
          queryClient.setQueryData<EventListItemDto>(getEventsGetQueryKey(eventId), patch);
          queryClient.setQueryData<EventListItemDto[]>(getEventsListQueryKey(), (list) => list?.map((item) => (item.id === eventId ? patch(item)! : item)));
          void queryClient.invalidateQueries({ queryKey: getEventsGetQueryKey(eventId) });
          void queryClient.invalidateQueries({ queryKey: getEventsListQueryKey() });
        },
        onError: (error) => toast.error(error instanceof ApiError ? error.message : '[500] 예산 저장에 실패했습니다.'),
      },
    );
  };

  return (
    <Input
      autoFocus
      inputMode="numeric"
      aria-label="예산(원)"
      value={draft}
      onChange={(e) => setDraft(formatBudget(parseBudgetInput(e.target.value)))}
      onClick={(e) => e.preventDefault()}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save();
        if (e.key === 'Escape') setEditing(false);
      }}
      size="sm"
    />
  );
}
