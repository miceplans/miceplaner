'use client';

import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@miceplans/ui';
import { ApiError } from '../../../lib/api';
import { getEventsGetQueryKey, getEventsListQueryKey, getEventsMembersQueryKey, useEventsTransferPm } from '../../../lib/api/generated/endpoints';
import type { EventMemberDto, UserDto } from '../../../lib/api/generated/model';

/**
 * 행사 상세의 'PM' 속성. 내부 직원 누구나 바꿀 수 있다(2026-12-03 결정). 고른 사람이 멤버가 아니면
 * PM으로 추가되고, 기존 PM은 일반 멤버가 된다. 서버가 권한을 다시 검사하고 감사 로그·알림을 남긴다.
 */
export function PmSelect({
  eventId,
  label,
  members,
  users,
  canChange,
}: {
  eventId: string;
  /** 현재 표시 이름(목록 응답의 pmName). 멤버 목록을 못 받았을 때 쓴다. */
  label: string;
  members: EventMemberDto[] | undefined;
  users: UserDto[] | undefined;
  canChange: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const candidates = useMemo(() => (users ?? []).filter((u) => u.role !== 'client'), [users]);
  const pmIds = useMemo(() => new Set((members ?? []).filter((m) => m.role === 'pm').map((m) => m.userId)), [members]);
  const text = members && users ? candidates.filter((u) => pmIds.has(u.id)).map((u) => u.name).join(', ') : label;
  const change = useEventsTransferPm({
    mutation: {
      onSuccess: () => {
        setOpen(false);
        void queryClient.invalidateQueries({ queryKey: getEventsMembersQueryKey(eventId) });
        void queryClient.invalidateQueries({ queryKey: getEventsGetQueryKey(eventId) });
        void queryClient.invalidateQueries({ queryKey: getEventsListQueryKey() });
        toast.info('PM을 바꿨습니다');
      },
      onError: (error) => toast.error(error instanceof ApiError ? error.message : '[500] PM 변경에 실패했습니다.'),
    },
  });

  if (!canChange) return <span title={text} className="block truncate">{text}</span>;

  return (
    <div className="relative -ml-[8px]" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={text || undefined}
        className={`block max-w-full truncate rounded-md px-[8px] py-[4px] text-base hover:bg-surface-subtle ${text ? 'text-fg' : 'text-fg-tertiary'}`}
      >
        {text || 'PM 선택'}
      </button>
      {open && (
        <ul role="listbox" className="absolute left-0 top-full z-20 m-0 mt-[4px] flex max-h-[280px] min-w-[220px] list-none flex-col overflow-auto rounded-xl bg-surface p-[4px] shadow-card">
          {candidates.map((u) => {
            const selected = pmIds.has(u.id);
            return (
              <li key={u.id} role="option" aria-selected={selected}>
                <button
                  type="button"
                  disabled={change.isPending || (selected && pmIds.size === 1)}
                  onClick={() => change.mutate({ id: eventId, data: { userId: u.id } })}
                  className="flex w-full items-center gap-[8px] rounded-md px-[10px] py-[6px] text-left text-base text-fg hover:bg-surface-subtle disabled:cursor-default"
                >
                  <span className="flex-1">{u.name}</span>
                  {selected && <span aria-hidden className="text-xs text-brand">✓</span>}
                </button>
              </li>
            );
          })}
          {!candidates.length && <li className="px-[10px] py-[6px] text-base text-fg-tertiary">선택할 수 있는 직원이 없습니다.</li>}
        </ul>
      )}
    </div>
  );
}
