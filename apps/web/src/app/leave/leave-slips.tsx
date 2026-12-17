'use client';

import { useMemo, useState } from 'react';
import { canRejectLeave } from '@miceplans/domain';
import { Button, ConfirmDialog, toast } from '@miceplans/ui';
import { getToken } from '../../lib/api';
import { useDirectoryUsers, useGetMe, useLeaveReject, useLeaveSlips } from '../../lib/api/generated/endpoints';
import type { LeaveSlipDto } from '../../lib/api/generated/model';
import { withWeekday } from '../../lib/weekday';
import { LEAVE_KINDS, type LeaveEmployee } from './data';
import { leaveErrorText, useRefreshLeave } from './use-work-check';

const KIND_LABEL = new Map<string, string>(LEAVE_KINDS.map((k) => [k.kind, k.label]));
const md = (date: string) => withWeekday(`${date.slice(5, 7)}.${date.slice(8, 10)}`, date);
const period = (s: LeaveSlipDto) => (s.startDate === s.endDate ? md(s.startDate) : `${md(s.startDate)} ~ ${md(s.endDate)}`);

/**
 * 접수된 휴무계. 제출하면 바로 승인이고 최고 관리자가 건마다 반려할 수 있다 (명세 F-12).
 * 최고 관리자는 전 직원의 것을, 그 밖의 직원은 본인 것만 본다.
 */
export function LeaveSlips({ employees }: { employees: LeaveEmployee[] }) {
  const me = useGetMe({ query: { enabled: getToken() !== null, staleTime: Infinity } });
  const manager = me.data ? canRejectLeave(me.data.role) : false;
  const slips = useLeaveSlips({ query: { enabled: getToken() !== null } });
  const users = useDirectoryUsers({ query: { enabled: getToken() !== null, staleTime: 60_000 } });
  const reject = useLeaveReject();
  const refresh = useRefreshLeave();
  const [target, setTarget] = useState<LeaveSlipDto | null>(null);
  const nameById = useMemo(
    () => new Map([...employees.map((e) => [e.id, e.name] as const), ...(users.data ?? []).map((u) => [u.id, u.name] as const)]),
    [employees, users.data],
  );
  const nameOf = (id: string) => nameById.get(id) ?? '알 수 없음';
  const list = slips.data ?? [];

  return (
    <section id="slips" className="flex w-full flex-col gap-[8px]">
      <h2 className="m-0 text-lg font-semibold text-fg">{manager ? '접수된 휴무계' : '내 휴무계'}</h2>
      <p className="m-0 text-sm text-fg-secondary">
        {manager ? '제출된 휴무계는 바로 승인됩니다. 받아들일 수 없으면 반려하세요. 반려하면 사용 일수에서 빠지고 신청자에게 알림이 갑니다.' : '휴무계는 제출하면 바로 승인되며, 최고 관리자가 반려하면 여기에 표시됩니다.'}
      </p>
      <div className="max-h-[320px] w-full overflow-auto rounded-lg border border-solid border-border">
        {list.map((s) => (
          <div key={s.id} className="flex min-h-[52px] min-w-[760px] items-center gap-[12px] border-b border-solid border-border px-[16px] py-[8px] text-base last:border-b-0">
            {manager ? <span title={nameOf(s.userId)} className="w-[90px] shrink-0 truncate font-medium text-fg">{nameOf(s.userId)}</span> : null}
            <span className="w-[80px] shrink-0 whitespace-nowrap text-fg">{KIND_LABEL.get(s.kind)}</span>
            <span className="w-[210px] shrink-0 whitespace-nowrap text-fg">{period(s)} · {s.days}일</span>
            <span title={s.reason} className="min-w-0 flex-1 truncate text-fg-secondary">
              {s.reason || '사유 없음'}{s.substituteId ? ` · 대체 ${nameOf(s.substituteId)}` : ''}
            </span>
            <span className={`shrink-0 whitespace-nowrap rounded-full px-[9px] py-[4px] text-xs font-semibold ${s.status === 'approved' ? 'bg-success-bg text-success-deep' : 'bg-error-bg text-error-delay'}`}>
              {s.status === 'approved' ? '승인' : '반려'}
            </span>
            {manager ? (
              <span className="flex w-[60px] shrink-0 justify-end">
                {s.status === 'approved' ? <Button variant="secondary" disabled={reject.isPending} onClick={() => setTarget(s)}>반려</Button> : null}
              </span>
            ) : null}
          </div>
        ))}
        {!list.length ? (
          <p className="m-0 px-[16px] py-[16px] text-base text-fg-tertiary">
            {slips.isPending ? '휴무계를 불러오는 중입니다.' : slips.isError ? '휴무계를 불러오지 못했습니다.' : '접수된 휴무계가 없습니다.'}
          </p>
        ) : null}
      </div>
      {target ? (
        <ConfirmDialog
          title={`${nameOf(target.userId)} 님의 휴무계를 반려할까요?`}
          body={`${KIND_LABEL.get(target.kind)} ${period(target)} (${target.days}일). 사용 일수에서 빠지고 신청자에게 알림이 갑니다.`}
          confirmLabel="반려"
          cancelLabel="닫기"
          onClose={() => setTarget(null)}
          onConfirm={() => {
            reject.mutate(
              { id: target.id },
              {
                onSuccess: () => toast.info('휴무계를 반려했습니다.'),
                onError: (error) => toast.error(leaveErrorText(error, '[500] 휴무계를 반려하지 못했습니다.')),
                onSettled: refresh,
              },
            );
            setTarget(null);
          }}
        />
      ) : null}
    </section>
  );
}
