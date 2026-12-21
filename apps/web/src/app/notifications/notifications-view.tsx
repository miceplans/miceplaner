'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DesktopNotificationToggle } from '../desktop-notification-toggle';
import { ApiError } from '../../lib/api';
import { desktopNotificationsSupported } from '../../lib/desktop';
import { getNotificationsListQueryKey, notificationsList, notificationsMarkRead, useApproveClientApplication, useNotificationsList } from '../../lib/api/generated/endpoints';
import type { NotificationsListParams } from '../../lib/api/generated/model';
import type { NotificationDto } from '@miceplans/contracts';
import { toast } from '@miceplans/ui';

const A = '/assets/notifications';

/** 알림 조회 파라미터. 쿼리 키(cache 갱신 포함)를 안정적으로 맞추려 한곳에 둔다. */
const LIST_PARAMS: NotificationsListParams = { limit: 50 };

/** 한 번에 읽음 처리할 수 있는 알림 수 (API 상한). */
const MARK_READ_BATCH = 100;

/** 목록에 보이지 않는 오래된 알림까지, 안 읽은 알림이 없어질 때까지 서버에 읽음으로 저장한다. */
async function markAllRead(): Promise<void> {
  for (;;) {
    const unread = await notificationsList({ unread: true, limit: MARK_READ_BATCH });
    if (!unread.length) return;
    const { updated } = await notificationsMarkRead({ ids: unread.map((item) => item.id) });
    if (!updated || unread.length < MARK_READ_BATCH) return;
  }
}

type Item = { id: string; title: string; time: string; at: string; href?: string; unread?: boolean; mention?: boolean; invite?: boolean; approved?: boolean };
type Group = { label: string; chip?: string; items: Item[] };

/** 알림 종류의 표시 이름. */
const KIND_LABEL: Record<NotificationDto['kind'], string> = {
  assigned: '담당자 지정',
  schedule_changed: '일정 변경',
  due_soon: '마감 임박',
  member_changed: '멤버 변경',
  pm_transferred: 'PM 변경',
  client_application: 'Client 가입 신청',
  notice: '공지',
  leave_requested: '휴무계 접수',
  leave_rejected: '휴무계 반려',
};

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** '2026-10-21T18:20' → '2026.10.21 (수) 18:20' — 요일을 포함한 상세 날짜 */
function formatDetail(at: string): string {
  const [date, clock] = at.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = clock.split(':').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${y}.${pad(m)}.${pad(d)} (${weekday}) ${pad(hh)}:${pad(mm)}`;
}

const GROUPS: Group[] = [];

const TABS = [
  { key: 'all', label: '전체', icon: 'tab-icon', count: 0 },
  { key: 'unread', label: '안읽음', icon: 'tab-icon1', count: 0 },
  { key: 'mention', label: '언급', icon: 'tab-icon2', count: 0 },
] as const;

type TabKey = (typeof TABS)[number]['key'];

export function NotificationsView() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabKey>('all');
  const [settingsOpen, setSettingsOpen] = useState(false);
  // API 미설정(정적 목업)이면 조회 실패로 data가 비어 빈 알림 상태를 유지한다.
  const notifications = useNotificationsList(LIST_PARAMS);
  const apiItems = notifications.data ?? [];
  const [approving, setApproving] = useState<string | null>(null);
  const approveMutation = useApproveClientApplication();

  const markAllMutation = useMutation({
    mutationFn: markAllRead,
    onError: (error) => toast.error(error instanceof ApiError ? error.message : '[500] 읽음 처리하지 못했습니다.'),
    // 일부만 저장됐을 수 있으므로 실패해도 다시 조회한다. 키 앞부분만 맞춰 데스크톱 알림용 조회까지 갱신한다.
    onSettled: () => queryClient.invalidateQueries({ queryKey: getNotificationsListQueryKey() }),
  });

  const applicationIdOf = (title: string) => title.match(/\[([0-9a-f-]{36})\]$/i)?.[1];
  const approve = (notification: NotificationDto) => {
    const applicationId = applicationIdOf(notification.title);
    if (!applicationId) return;
    setApproving(notification.id.toString());
    approveMutation.mutate(
      { id: applicationId },
      {
        onSuccess: () => {
          // 알림 목록 캐시에서 해당 알림만 읽음으로 바꾼다.
          queryClient.setQueryData<NotificationDto[]>(getNotificationsListQueryKey(LIST_PARAMS), (items) =>
            items?.map((item) => (item.id === notification.id ? { ...item, readAt: new Date().toISOString(), actionStatus: 'approved' } : item)),
          );
          toast.info('Client 신청을 승인했습니다.');
        },
        onError: (error) => {
          toast.error(error instanceof ApiError ? error.message : '[500] 승인에 실패했습니다.');
        },
        onSettled: () => setApproving(null),
      },
    );
  };

  const apiGroups: Group[] = apiItems.length ? [{ label: '최근 알림', items: apiItems.map((item) => ({
    id: item.id.toString(), title: item.title.replace(/\s*\[[0-9a-f-]{36}\]$/i, ''), time: KIND_LABEL[item.kind],
    href: item.kind === 'leave_requested' || item.kind === 'leave_rejected' ? '/leave#slips' : undefined,
    at: item.createdAt.replace(/\.\d{3}Z$/, '').replace('Z', ''), unread: !item.readAt,
    invite: item.kind === 'client_application' && item.actionStatus === 'pending',
    approved: item.kind === 'client_application' && item.actionStatus === 'approved',
  })) }] : GROUPS;

  const visible = (i: Item) => (tab === 'unread' ? i.unread : tab === 'mention' ? i.mention : true);
  const groups = apiGroups.map((g) => ({ ...g, items: g.items.filter(visible) })).filter((g) => g.items.length > 0);

  return (
    <div className="flex min-h-[900px] w-full flex-col leading-[normal]">
      <div className="flex h-[56px] shrink-0 items-center gap-[12px] border-b border-solid border-border bg-surface px-[16px]">
        <div className="flex h-full items-center">
          <span className="whitespace-nowrap text-base font-medium text-fg">알림</span>
        </div>
        <div className="h-px min-w-px flex-1" />
      </div>
      <div className="relative flex min-h-px flex-1 flex-col bg-surface">
        <div className="flex h-[52px] shrink-0 items-center gap-[10px] border-b border-solid border-border px-[24px] max-md:gap-[6px] max-md:px-[12px]">
          <div className="flex h-full items-start gap-[2px] max-md:min-w-0 max-md:overflow-x-auto" role="tablist">
            {TABS.map((t) => {
              const on = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setTab(t.key)}
                  className={`flex h-full shrink-0 items-center gap-[7px] px-[12px] max-md:gap-[4px] max-md:px-[8px] ${on ? 'border-b-2 border-solid border-brand' : ''}`}
                >
                  <img alt="" src={`${A}/${t.icon}.svg`} className="size-[15px] max-md:hidden" />
                  <span className={`whitespace-nowrap text-base ${on ? 'font-medium text-brand' : 'text-fg-secondary'}`}>{t.label}</span>
                  <span className={`whitespace-nowrap text-xs ${on ? 'text-brand' : 'text-fg-tertiary'}`}>{t.count}</span>
                </button>
              );
            })}
          </div>
          <div className="h-px min-w-px flex-1" />
          <button
            type="button"
            disabled={markAllMutation.isPending}
            onClick={() => markAllMutation.mutate()}
            className="flex h-[30px] shrink-0 items-center gap-[6px] rounded-sm border border-solid border-border bg-surface px-[11px] disabled:opacity-50"
          >
            <img alt="" src={`${A}/mark-icon.svg`} className="size-[13px]" />
            <span className="whitespace-nowrap text-base font-medium text-fg-secondary">모두 읽음<span className="max-md:hidden"> 처리</span></span>
          </button>
          <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setSettingsOpen(false); }}>
            <button
              type="button"
              aria-label="알림 설정"
              aria-haspopup="menu"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((v) => !v)}
              className="flex size-[30px] items-center justify-center rounded-sm border border-solid border-border bg-surface"
            >
              <img alt="" src={`${A}/settings-icon.svg`} className="size-[15px]" />
            </button>
            {settingsOpen && (
              <div role="menu" className="absolute right-0 top-full z-20 mt-[4px] flex w-[220px] flex-col gap-[6px] rounded-lg bg-surface p-[10px] shadow-card">
                <p className="m-0 text-xs font-semibold text-fg-secondary">알림 설정</p>
                {desktopNotificationsSupported() ? (
                  <DesktopNotificationToggle />
                ) : (
                  <p className="m-0 text-xs text-fg-tertiary">이 브라우저는 데스크톱 알림을 지원하지 않습니다.</p>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex min-h-px w-full flex-1 flex-col items-start gap-[18px] px-[24px] py-[20px] max-md:px-[16px]">
          {groups.map((g) => (
            <div key={g.label} className="flex w-full flex-col items-start gap-[18px]">
              <div className="flex w-full items-center gap-[8px]">
                <span className="whitespace-nowrap text-base font-semibold text-fg">{g.label}</span>
                {g.chip ? (
                  <span className="flex h-[18px] items-center justify-center whitespace-nowrap rounded-md bg-brand-tint px-[7px] text-2xs font-medium text-brand">{g.chip}</span>
                ) : null}
              </div>
              <div className="flex w-full flex-col items-start rounded-lg border border-solid border-border-soft bg-surface">
                {g.items.map((it, idx) => {
                  return (
                    <div
                      key={it.id}
                      className={`flex h-[62px] w-full shrink-0 items-center gap-[12px] px-[16px] py-[13px] ${idx < g.items.length - 1 ? 'border-b border-solid border-border' : ''}`}
                    >
                      <div className="flex h-full min-w-px flex-1 flex-col items-start gap-[4px]">
                        <p title={it.title} className="m-0 w-full truncate text-base font-semibold leading-[1.4] text-fg">
                          {it.href ? <a href={it.href} className="text-fg hover:underline">{it.title}</a> : it.title}
                        </p>
                        <div className="flex items-center gap-[6px] whitespace-nowrap text-xs">
                          <span className="text-fg-secondary">{it.time}</span>
                          <span className="text-fg-tertiary">·</span>
                          <span className="text-fg-tertiary">{formatDetail(it.at)}</span>
                        </div>
                      </div>
                      {it.invite ? (
                        <div className="flex items-center gap-[4px]">
                          <button type="button" disabled={approving === it.id} onClick={() => {
                            const notification = apiItems.find((item) => item.id.toString() === it.id);
                            if (notification) void approve(notification);
                          }} className="flex h-[26px] items-center justify-center rounded-sm bg-brand px-[10px] text-xs font-medium text-fg-inverse disabled:opacity-50">{approving === it.id ? '승인 중…' : '승인'}</button>
                        </div>
                      ) : null}
                      {it.approved ? (
                        <span className="flex h-[26px] items-center justify-center rounded-sm bg-bg-secondary px-[10px] text-xs font-medium text-fg-secondary">승인 완료</span>
                      ) : null}
                      {it.unread ? <img alt="" src={`${A}/unread-dot.svg`} className="size-[7px] shrink-0" /> : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
