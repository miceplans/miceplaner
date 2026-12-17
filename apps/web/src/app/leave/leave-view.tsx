'use client';

import { useMemo } from 'react';
import { Button, FlowTopbar, PageFrame } from '@miceplans/ui';
import { LeaveCalendar } from './leave-calendar';
import { LeaveSlips } from './leave-slips';
import { LocalLeaveNotice } from './local-leave-notice';
import { LEAVE_ME, LOW_REMAINING_DAYS, MONTH_LABELS, compRemainingOf, remainingOf, type LeaveEmployee } from './data';
import { getToken } from '../../lib/api';
import { useGetMe, useLeaveBalances } from '../../lib/api/generated/endpoints';

function formatDays(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** 연차 현황 표의 묶음 열. 대휴는 총 연차에서 차감하지 않으므로 따로 보여 준다 (명세 F-12). */
const COLUMN_GROUPS = [
  { label: '연차', columns: ['사용', '잔여'] },
  { label: '대휴', columns: ['발생', '사용', '잔여'] },
];

export function LeaveView() {
  const year = new Date().getFullYear();
  const balances = useLeaveBalances({ year });
  const me = useGetMe({ query: { enabled: getToken() !== null, staleTime: Infinity } });
  const employees: LeaveEmployee[] = useMemo(
    () =>
      (balances.data ?? []).map((b) => ({
        id: b.userId,
        name: b.name,
        role: b.jobTitle,
        total: b.total,
        used: b.used,
        monthly: b.monthly,
        compEarned: b.compEarned,
        compUsed: b.compUsed,
      })),
    [balances.data],
  );
  // 로그인 사용자 연동 전까지는 빈 값(LEAVE_ME)으로 둔다.
  const meEmployee = employees.find((e) => e.id === me.data?.id) ?? LEAVE_ME;

  return (
    <PageFrame topbar={<FlowTopbar showToggle title="연차 사용 현황" />} mainClassName="bg-surface">
      <div className="flex min-h-px flex-1 flex-col items-start gap-[16px] px-[24px] py-[20px]">
        <div className="flex w-full justify-end">
          <Button href="/leave/request">휴무계 작성</Button>
        </div>
        <LocalLeaveNotice />
        <LeaveSlips employees={employees} />

        <div className="flex w-full flex-col items-start overflow-x-auto rounded-lg border border-solid border-border">
          <div className="flex h-[52px] w-full min-w-[980px] shrink-0 items-center gap-[12px] border-b border-solid border-border bg-surface-sunken px-[16px] text-2xs font-semibold tracking-[0.4px] text-fg-tertiary">
            <span className="w-[120px] shrink-0">이름</span>
            <span className="w-[100px] shrink-0">직무</span>
            <span className="w-[60px] shrink-0">총 연차</span>
            {COLUMN_GROUPS.map((g) => (
              <div key={g.label} className="flex shrink-0 flex-col gap-[4px]">
                <span className="border-b border-solid border-border pb-[4px] text-fg-secondary">{g.label}</span>
                <div className="flex gap-[12px]">
                  {g.columns.map((c) => (
                    <span key={c} className="w-[52px] shrink-0">{c}</span>
                  ))}
                </div>
              </div>
            ))}
            <span className="flex-1 whitespace-nowrap">연차 월별 사용(1~12월)</span>
          </div>
          {employees.map((e, i) => {
            const remaining = remainingOf(e);
            const low = remaining <= LOW_REMAINING_DAYS;
            return (
              <div
                key={e.id}
                className={`flex w-full min-w-[980px] shrink-0 items-center gap-[12px] px-[16px] ${i < employees.length - 1 ? 'border-b border-solid border-border' : ''}`}
              >
                <div className="flex h-[48px] w-[120px] shrink-0 items-center">
                  <span title={e.name} className="truncate text-base font-medium text-fg">{e.name}</span>
                </div>
                <span className="w-[100px] shrink-0 truncate text-base text-fg-secondary">{e.role}</span>
                <span className="w-[60px] shrink-0 whitespace-nowrap text-base text-fg">{formatDays(e.total)}일</span>
                <span className="w-[52px] shrink-0 whitespace-nowrap text-base text-fg">{formatDays(e.used)}일</span>
                <span className={`w-[52px] shrink-0 whitespace-nowrap text-base font-semibold ${low ? 'text-error' : 'text-fg'}`}>
                  {formatDays(remaining)}일
                </span>
                <span className="w-[52px] shrink-0 whitespace-nowrap text-base text-fg">{formatDays(e.compEarned)}일</span>
                <span className="w-[52px] shrink-0 whitespace-nowrap text-base text-fg">{formatDays(e.compUsed)}일</span>
                <span className="w-[52px] shrink-0 whitespace-nowrap text-base font-semibold text-fg">{formatDays(compRemainingOf(e))}일</span>
                <div className="flex flex-1 items-center gap-[4px]">
                  {MONTH_LABELS.map((m, mi) => {
                    const days = e.monthly[mi] ?? 0;
                    return (
                      <span
                        key={m}
                        title={`${m}월: ${days > 0 ? `${formatDays(days)}일 사용` : '사용 없음'}`}
                        className={`flex h-[20px] w-[22px] items-center justify-center rounded-sm text-2xs ${
                          days > 0 ? 'bg-brand-tint font-semibold text-brand' : 'bg-surface-chip text-fg-tertiary'
                        }`}
                      >
                        {days > 0 ? formatDays(days) : '·'}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {!employees.length && (
            <p className="m-0 w-full px-[16px] py-[20px] text-base text-fg-tertiary">
              {balances.isPending ? '연차 정보를 불러오는 중입니다.' : '등록된 직원 연차 정보가 없습니다.'}
            </p>
          )}
        </div>
        <LeaveCalendar employees={employees} me={meEmployee} />
        <p className="m-0 text-2xs text-fg-tertiary">잔여 연차가 {LOW_REMAINING_DAYS}일 이하인 직원은 빨간색으로 표시됩니다.</p>
        <p className="m-0 text-2xs text-fg-tertiary">캘린더의 토·일 날짜를 누르면 내 주말 근무를 체크할 수 있고 근무자 이름이 모두에게 보이며, 근무 1일당 대휴 1일이 발생해 다른 날짜에 대휴로 사용할 수 있습니다. 휴가를 누르면 사유와 대체 근무자를 보고, 내 휴가는 취소할 수 있습니다.</p>
      </div>
    </PageFrame>
  );
}
