'use client';

import { useCallback, useMemo, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog, FlowTopbar, PageFrame, Select, ViewTabs, toast, usePersisted, type ViewTab } from '@miceplans/ui';
import { getToken, ApiError, isVersionConflict } from '../../lib/api';
import {
  eventItemsCreate,
  eventItemsList,
  getEventItemsListQueryKey,
  useDirectoryUsers,
  useEventsList,
  useEventsMembers,
  useGetMe,
  useItemsAssign,
  useItemsRemove,
  useItemsReschedule,
  useItemsUpdate,
} from '../../lib/api/generated/endpoints';
import type { EventItemDtoStatus } from '../../lib/api/generated/model';
import {
  ALL,
  DOT_OF,
  ITEM_STATUSES,
  avatarTone,
  fmtDue,
  tasksFromItems,
  type Column,
  type DialogState,
  type EventOption,
  type SortMode,
  type Task,
  type TaskFormValues,
} from './task-board-model';
import { taskBoardPrefsStore } from './task-board-store';
import { TaskCard } from './task-card';
import { EventSelect } from './event-select';
import { TaskDetailDialog } from './task-detail-dialog';
import { TaskDialog } from './task-dialog';

const A = '/assets/task-board';

type TabKey = 'board' | 'list' | 'mine';

const TABS: (ViewTab & { key: TabKey })[] = [
  { key: 'board', label: '보드', icon: '/assets/task-board/tab-board.svg' },
  { key: 'list', label: '목록', icon: '/assets/task-board/tab-list.svg' },
  { key: 'mine', label: '내 할 일', icon: '/assets/task-board/tab-mine.svg' },
];

export function TaskBoard() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('board');
  const [{ event: savedEvent, sortMode }, setPrefs] = usePersisted(taskBoardPrefsStore);
  const setEvent = (next: string) => setPrefs((prev) => ({ ...prev, event: next }));
  const setSortMode = (next: SortMode) => setPrefs((prev) => ({ ...prev, sortMode: next }));
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);

  const me = useGetMe({ query: { enabled: getToken() !== null, staleTime: Infinity } });
  const meId = me.data?.id ?? null;
  const events = useEventsList();
  const users = useDirectoryUsers({ query: { enabled: getToken() !== null, staleTime: 60_000 } });
  const eventList = useMemo(() => events.data ?? [], [events.data]);
  const eventIds = useMemo(() => eventList.map((e) => e.id), [eventList]);
  // 전체 보드는 모든 행사의 할 일을 모아 본다. 행사 수가 적어 행사별 쿼리를 묶는다.
  const itemQueries = useQueries({
    queries: eventIds.map((id) => ({
      queryKey: getEventItemsListQueryKey(id),
      queryFn: () => eventItemsList(id),
      staleTime: 30_000,
    })),
  });

  // 행사 필터는 행사 id로 저장한다. 예전에 이름으로 저장된 값이나 사라진 행사면 전체로 본다.
  const event = savedEvent !== ALL && eventList.some((e) => e.id === savedEvent) ? savedEvent : ALL;
  /** 내 행사(PM·AM, 사용자 id 기준) 우선, 같은 그룹 안에서는 최근 행사 순. */
  const EVENTS: EventOption[] = useMemo(
    () =>
      eventList.map((e) => ({
        id: e.id,
        name: e.name,
        startDate: e.startDate,
        mine: e.myRole === 'pm' || e.myRole === 'am',
      })),
    [eventList],
  );
  const SORTED_EVENTS = useMemo(
    () => [...EVENTS].sort((a, b) => Number(b.mine) - Number(a.mine) || b.startDate.localeCompare(a.startDate)),
    [EVENTS],
  );
  // 할 일을 추가할 수 있는 행사: 내가 멤버인 행사(Super Admin은 전체). 서버도 같은 기준으로 403을 준다.
  const isSuperAdmin = me.data?.role === 'super_admin';
  const WRITABLE_EVENTS = useMemo(() => {
    const member = new Set(eventList.filter((e) => e.myRole !== null).map((e) => e.id));
    return isSuperAdmin ? SORTED_EVENTS : SORTED_EVENTS.filter((e) => member.has(e.id));
  }, [SORTED_EVENTS, eventList, isSuperAdmin]);

  const userNameById = useMemo(() => new Map((users.data ?? []).map((u) => [u.id, u.name])), [users.data]);
  // 담당자는 행사 멤버만 될 수 있다(명세 3.1, 서버도 409로 거부). 대화상자에서 고른 행사의 멤버만 후보로 보여 주고,
  // 이름 → id도 그 멤버 안에서 찾는다. 전체 직원 명단으로 찾으면 동명이인이나 멤버가 아닌 사람이 골라진다.
  const [dialogEventId, setDialogEventId] = useState('');
  const dialogMembers = useEventsMembers(dialogEventId, { query: { enabled: dialog !== null && dialogEventId !== '' } });
  const memberIdByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of dialogMembers.data ?? []) {
      const name = userNameById.get(m.userId);
      if (name && !map.has(name)) map.set(name, m.userId);
    }
    return map;
  }, [dialogMembers.data, userNameById]);
  const assigneeNames = useMemo(() => [...memberIdByName.keys()].sort((a, b) => a.localeCompare(b, 'ko')), [memberIdByName]);

  const tasks: Task[] = useMemo(() => {
    const list: Task[] = [];
    itemQueries.forEach((query, i) => {
      const ev = eventList[i];
      if (!ev) return;
      list.push(...tasksFromItems(ev, query.data ?? [], userNameById));
    });
    return list;
  }, [itemQueries, eventList, userNameById]);

  const columns: Column[] = useMemo(
    () =>
      ITEM_STATUSES.map((s) => ({
        id: s,
        name: s,
        dot: DOT_OF[s],
        done: s === '완료',
        cancelled: s === '취소',
        tasks: [],
      })),
    [],
  );

  const updateItem = useItemsUpdate();
  const assignItem = useItemsAssign();
  const rescheduleItem = useItemsReschedule();
  const removeItem = useItemsRemove();

  const refreshEvent = (eventId: string) =>
    queryClient.invalidateQueries({ queryKey: getEventItemsListQueryKey(eventId) });
  const failToast = (error: unknown, fallback: string) =>
    toast.error(
      isVersionConflict(error)
        ? '다른 사람이 먼저 바꿨습니다. 최신 내용을 불러왔으니 다시 확인해 주세요.'
        : error instanceof ApiError ? error.message : fallback,
    );

  const boardColumns = useMemo(
    () => columns.map((c) => ({ ...c, tasks: tasks.filter((t) => t.status === c.id && (event === ALL || t.eventId === event)) })),
    [columns, tasks, event],
  );
  const visibleTasks = useMemo(
    () =>
      tab === 'mine'
        ? tasks.filter((task) => meId !== null && (task.createdById === meId || task.assigneeId === meId))
        : tasks.filter((task) => event === ALL || task.eventId === event),
    [tasks, tab, meId, event],
  );
  /** 마감일 없는 항목은 어느 방향이든 맨 뒤로. 기본은 현행 순서 유지(안정 정렬). */
  const sortedTasks = useMemo(
    () =>
      [...visibleTasks].sort((a, b) => {
        if (sortMode === 'default') return 0;
        if (!a.due && !b.due) return 0;
        if (!a.due) return 1;
        if (!b.due) return -1;
        return sortMode === 'due-asc' ? a.due.localeCompare(b.due) : b.due.localeCompare(a.due);
      }),
    [visibleTasks, sortMode],
  );

  let editTarget: { task: Task; status: string } | null = null;
  if (dialog?.mode === 'edit') {
    const task = tasks.find((t) => t.id === dialog.taskId);
    if (task) editTarget = { task, status: task.status };
  }

  const viewTarget = dialog?.mode === 'view' ? tasks.find((t) => t.id === dialog.taskId) : undefined;
  const closeDialog = useCallback(() => setDialog(null), []);

  /** 할 일은 스케줄(program) 아래에만 둘 수 있다. 같은 이름의 스케줄이 있으면 그 아래에, 없으면 스케줄을 만들어 넣는다. */
  const addTask = async (values: TaskFormValues): Promise<void> => {
    const ev = eventList.find((e) => e.id === values.event);
    if (!ev) {
      toast.error('행사를 찾을 수 없습니다. 행사를 다시 골라 주세요.');
      return;
    }
    const scheduleTitle = values.schedule.trim() || '일정 미지정';
    const who = values.who.trim();
    const assigneeId = who ? memberIdByName.get(who) : null;
    if (assigneeId === undefined) {
      toast.error(`[400] '${who}' 님은 이 행사 멤버가 아니라 담당자로 지정할 수 없습니다.`);
      return;
    }
    try {
      // 목록을 아직 못 받았거나 앞선 시도에서 스케줄만 만들어졌을 때 같은 스케줄을 또 만들지 않게 최신 목록에서 찾는다.
      const items = await queryClient.fetchQuery({ queryKey: getEventItemsListQueryKey(ev.id), queryFn: () => eventItemsList(ev.id), staleTime: 0 });
      const existing = items.find((it) => it.kind === 'program' && it.status !== '취소' && it.title === scheduleTitle);
      const parentId = existing?.id ?? (await eventItemsCreate(ev.id, {
        kind: 'program', parentId: null, title: scheduleTitle, description: '', part: null, status: '할 일', startsOn: null, dueOn: null,
        startMinute: null, endMinute: null, assigneeId: null,
      })).id;
      await eventItemsCreate(ev.id, {
        kind: 'task', parentId, title: values.title, description: '', part: null, status: values.status as EventItemDtoStatus,
        startsOn: null, dueOn: values.due, startMinute: null, endMinute: null,
        assigneeId,
      });
      // 저장된 뒤에만 닫는다. 실패하면 입력한 내용을 그대로 두고 다시 시도하게 한다.
      setDialog(null);
    } catch (error) {
      failToast(error, '[500] 할 일 추가에 실패했습니다.');
    } finally {
      void refreshEvent(ev.id);
    }
  };

  /**
   * 제목·상태 → 담당자 → 마감일 순서로 하나씩 저장한다. 제목·상태 저장도 version을 올리므로,
   * 담당자·마감일은 바로 앞 응답의 version으로 보내야 낡은 version 충돌(409)이 나지 않는다.
   */
  const updateTask = async (taskId: string, values: TaskFormValues): Promise<void> => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.createdById !== meId) return;
    const who = values.who.trim();
    const nextAssignee = who ? (who === task.who ? task.assigneeId : memberIdByName.get(who)) : null;
    if (nextAssignee === undefined) {
      toast.error(`[400] '${who}' 님은 이 행사 멤버가 아니라 담당자로 지정할 수 없습니다.`);
      return;
    }
    try {
      let { version } = await updateItem.mutateAsync({ id: taskId, data: { title: values.title, status: values.status as EventItemDtoStatus } });
      if (nextAssignee !== task.assigneeId) {
        ({ version } = await assignItem.mutateAsync({ id: taskId, data: { assigneeId: nextAssignee, expectedVersion: version } }));
      }
      if (values.due !== task.due) {
        await rescheduleItem.mutateAsync({ id: taskId, data: { startsOn: null, dueOn: values.due, expectedVersion: version } });
      }
      setDialog(null);
    } catch (error) {
      failToast(error, '[500] 할 일 수정에 실패했습니다.');
    } finally {
      void refreshEvent(task.eventId);
    }
  };

  /** 담당자 액션: 완료 컬럼으로 이동. */
  const completeTask = (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.assigneeId !== meId || task.status === '완료' || task.status === '취소') return;
    updateItem.mutate(
      { id: taskId, data: { status: '완료' } },
      { onSuccess: () => refreshEvent(task.eventId), onError: (error) => failToast(error, '[500] 완료 처리에 실패했습니다.') },
    );
  };

  const removeTask = (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.createdById !== meId) return;
    removeItem.mutate(
      { id: taskId },
      { onSuccess: () => refreshEvent(task.eventId), onError: (error) => failToast(error, '[500] 삭제에 실패했습니다.') },
    );
    setDeleting(null);
  };

  /** 생성자만 수정 다이얼로그를 연다. */
  const openEdit = (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.createdById !== meId) return;
    setDialog({ mode: 'edit', taskId });
  };

  return (
    <PageFrame topbar={<FlowTopbar leading={<EventSelect value={event} onChange={setEvent} events={SORTED_EVENTS} />} />}>
      <ViewTabs
        tabs={TABS}
        active={TABS.findIndex((t) => t.key === tab)}
        onChange={(i) => setTab(TABS[i]!.key)}
        bordered
      />
      {tab === 'board' ? (
        <div className="flex flex-1 items-stretch gap-[16px] overflow-x-auto p-[24px] max-md:p-[12px]">
          {boardColumns.map((c) => (
          <section key={c.id} className="flex w-[276px] shrink-0 flex-col items-start gap-[10px] rounded-lg bg-surface-sidebar p-[10px]">
            <div className="flex h-[26px] w-full items-center gap-[7px]">
              <img alt="" src={`${A}/${c.dot}.svg`} className="size-[8px]" />
              <h2 className="m-0 text-base font-semibold whitespace-nowrap text-fg">{c.name}</h2>
              <span className="flex h-[18px] items-center justify-center rounded-md bg-border-strong px-[6px] text-2xs font-medium text-fg-secondary">
                {c.tasks.length}
              </span>
              <div className="h-px min-w-px flex-1" />
              <button type="button" aria-label={`${c.name} 카드 추가`} onClick={() => setDialog({ mode: 'add', status: c.id })} className="flex shrink-0">
                <img alt="" src={`${A}/add.svg`} className="size-[14px]" />
              </button>
            </div>
            {c.tasks.map((t) => (
              <TaskCard
                key={t.id}
                task={t}
                dim={c.done || c.cancelled}
                strike={c.cancelled}
                canEdit={isSuperAdmin || t.createdById === meId}
                canComplete={(isSuperAdmin || t.assigneeId === meId) && !c.done && !c.cancelled}
                onOpen={() => setDialog({ mode: 'view', taskId: t.id })}
                onEdit={() => openEdit(t.id)}
                onComplete={() => completeTask(t.id)}
                onDelete={() => setDeleting(t)}
              />
            ))}
          </section>
          ))}
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-[8px] p-[24px] max-md:p-[12px]" role="tabpanel">
          <div className="flex items-center justify-between gap-[12px]">
            <p className="text-base text-fg-secondary">{tab === 'mine' ? '내가 작성했거나 담당인 Tasks' : '모든 Tasks'}</p>
            <label className="flex items-center gap-[6px] text-sm whitespace-nowrap text-fg-secondary">
              정렬
              <Select value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)} className="shrink-0">
                <option value="default">기본</option>
                <option value="due-asc">마감일 빠른 순</option>
                <option value="due-desc">마감일 느린 순</option>
              </Select>
            </label>
          </div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <div className="min-w-[680px]">
              {sortedTasks.map((task) => (
                <div key={task.id} onClick={() => setDialog({ mode: 'view', taskId: task.id })} className="flex min-h-[56px] cursor-pointer items-center gap-[16px] border-b border-border px-[16px] text-base last:border-b-0">
                  <span className="w-[100px] shrink-0 text-fg-secondary">{task.status}</span>
                  <button type="button" aria-haspopup="dialog" title={task.title} className={`min-w-0 flex-1 truncate text-left font-medium ${task.status === '취소' ? 'text-fg-secondary line-through' : 'text-fg'}`}>{task.title}</button>
                  <span className={`w-[100px] shrink-0 whitespace-nowrap ${task.late && task.due ? 'text-error-delay' : 'text-fg-secondary'}`}>{fmtDue(task.due)}</span>
                  <span className={`flex h-[22px] shrink-0 items-center justify-center rounded-lg px-[6px] text-2xs font-semibold whitespace-nowrap ${avatarTone(task.who || '?')}`}>{task.who || '미배정'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {dialog?.mode === 'add' ? (
        <TaskDialog
          mode="add"
          columns={columns}
          events={WRITABLE_EVENTS}
          assignees={assigneeNames}
          defaultStatus={dialog.status}
          defaultEvent={WRITABLE_EVENTS.some((e) => e.id === event) ? event : (WRITABLE_EVENTS[0]?.id ?? '')}
          onCancel={() => setDialog(null)}
          onSubmit={addTask}
          onEventChange={setDialogEventId}
        />
      ) : null}
      {viewTarget ? (
        <TaskDetailDialog
          task={viewTarget}
          event={eventList.find((e) => e.id === viewTarget.eventId)}
          canEdit={isSuperAdmin || viewTarget.createdById === meId}
          canComplete={(isSuperAdmin || viewTarget.assigneeId === meId) && viewTarget.status !== '완료' && viewTarget.status !== '취소'}
          onEdit={() => openEdit(viewTarget.id)}
          onComplete={() => completeTask(viewTarget.id)}
          onDelete={() => {
            closeDialog();
            setDeleting(viewTarget);
          }}
          onClose={closeDialog}
        />
      ) : null}
      {dialog?.mode === 'edit' && editTarget ? (
        <TaskDialog
          mode="edit"
          columns={columns}
          events={SORTED_EVENTS}
          assignees={assigneeNames}
          initial={{
            title: editTarget.task.title,
            event: editTarget.task.eventId,
            schedule: editTarget.task.schedule === '일정 미지정' ? '' : editTarget.task.schedule,
            due: editTarget.task.due,
            who: editTarget.task.who,
            status: editTarget.status,
          }}
          defaultEvent={editTarget.task.eventId}
          eventLabel={editTarget.task.event}
          onCancel={() => setDialog(null)}
          onSubmit={(values) => updateTask(editTarget.task.id, values)}
          onEventChange={setDialogEventId}
        />
      ) : null}
      {deleting ? (
        <ConfirmDialog
          title="할 일 삭제"
          body={`'${deleting.title}' 할 일을 삭제할까요? 삭제 후에는 복구할 수 없습니다.`}
          onConfirm={() => removeTask(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </PageFrame>
  );
}
