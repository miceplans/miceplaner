import type { EventItemDto, GeneralTaskDto } from '../../lib/api/generated/model';
import { withWeekday } from '../../lib/weekday';

/** 칸반 열. 상태값 자체가 열 ID가 된다. */
export const ITEM_STATUSES = ['할 일', '진행 중', '검토 대기', '보류', '취소', '완료'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const DOT_OF: Record<ItemStatus, string> = {
  '할 일': 'dot-todo',
  '진행 중': 'dot-progress',
  '검토 대기': 'dot-review',
  '보류': 'dot-hold',
  '취소': 'dot-cancel',
  '완료': 'dot-done',
};

/** 담당자 배지 톤. 고정 명단 대신 이름 문자 합으로 정해 같은 사람은 같은 색을 쓰게 한다. */
const AVATAR_TONES = [
  'bg-notice-bg text-notice',
  'bg-success-bg text-success-deep',
  'bg-info-bg text-brand-blue',
  'bg-surface-chip text-fg-secondary',
  'bg-submit-bg text-brand-soft',
];
export function avatarTone(name: string): string {
  let h = 0;
  for (const ch of name) h = (h + ch.charCodeAt(0)) % 997;
  return AVATAR_TONES[h % AVATAR_TONES.length]!;
}

/** 저장 형식은 yyyy-mm-dd. 화면에는 MM.DD (요일)로 표시. */
export const fmtDue = (due: string | null) => (due ? withWeekday(`${due.slice(5, 7)}.${due.slice(8, 10)}`, due) : '-');

/** 상세 창의 날짜 표시. YYYY.MM.DD (요일) */
export const fmtFullDate = (date: string) => withWeekday(date.replaceAll('-', '.'), date);
export const fmtPeriod = (start: string, end: string) =>
  start === end ? fmtFullDate(start) : `${fmtFullDate(start)} ~ ${fmtFullDate(end)}`;

// 지연 판정 기준일(로컬 시간대 YYYY-MM-DD).
export const TODAY = new Date().toLocaleDateString('sv-SE');

export type Task = {
  id: string;
  /** 행사 없는 할 일이면 null. */
  eventId: string | null;
  event: string;
  schedule: string;
  title: string;
  description: string;
  /** 하위 할 일이면 상위 할 일의 제목. 할 일이면 null. */
  parentTask: string | null;
  part: string | null;
  startsOn: string | null;
  due: string | null;
  late?: boolean;
  who: string;
  assigneeId: string | null;
  createdBy: string;
  createdById: string;
  status: ItemStatus;
  /** 취소한 이유. 취소가 아니면 빈 문자열이다. */
  cancelReason: string;
  version: number;
};
export type Column = { id: ItemStatus; name: string; dot: string; done?: boolean; cancelled?: boolean; tasks: Task[] };

export type EventOption = { id: string; name: string; startDate: string; mine: boolean };

export const ALL = '전체 행사';
/** 행사 필터와 배지에서 행사 없는 할 일을 가리키는 값. */
export const NO_EVENT = '행사 없음';

/** 담당자 후보. 이름이 같은 사람을 구분하도록 id로 고른다. */
export type AssigneeOption = { id: string; label: string };

export type SortMode = 'default' | 'due-asc' | 'due-desc';

/** event는 행사 id이고, 빈 문자열이면 행사 없는 할 일이다. */
export type TaskFormValues = { title: string; event: string; schedule: string; due: string | null; assigneeId: string | null; status: string; cancelReason: string };

export type DialogState = { mode: 'add'; status: string; due?: string } | { mode: 'edit' | 'view'; taskId: string };

const isLate = (it: { dueOn: string | null; status: string }) => !!it.dueOn && it.dueOn < TODAY && it.status !== '완료' && it.status !== '취소';

/** 행사 항목(서버)을 할 일 목록으로 바꾼다. 스케줄(program)은 할 일이 아니므로 뺀다. */
export function tasksFromItems(
  event: { id: string; name: string },
  items: readonly EventItemDto[],
  userNameById: ReadonlyMap<string, string>,
): Task[] {
  const byId = new Map(items.map((it) => [it.id, it]));
  // 할 일·하위 할 일의 '일정'은 맨 위 스케줄(program) 제목이다.
  const rootTitle = (parentId: string | null): string | undefined => {
    let cur = parentId ? byId.get(parentId) : undefined;
    while (cur?.parentId) cur = byId.get(cur.parentId);
    return cur?.title;
  };
  return items
    .filter((it) => it.kind !== 'program')
    .map((it) => {
      const parent = it.parentId ? byId.get(it.parentId) : undefined;
      return {
        id: it.id,
        eventId: event.id,
        event: event.name,
        schedule: rootTitle(it.parentId) || '일정 미지정',
        title: it.title,
        description: it.description,
        parentTask: parent && parent.kind !== 'program' ? parent.title : null,
        part: it.part,
        startsOn: it.startsOn,
        due: it.dueOn,
        late: isLate(it),
        who: it.assigneeId ? (userNameById.get(it.assigneeId) ?? '') : '',
        assigneeId: it.assigneeId,
        createdBy: userNameById.get(it.createdBy) ?? '',
        createdById: it.createdBy,
        status: it.status,
        cancelReason: it.cancelReason,
        version: it.version,
      };
    });
}

/** 행사 없는 할 일(제안서 등)을 보드의 할 일로 바꾼다. */
export function tasksFromGeneral(items: readonly GeneralTaskDto[], userNameById: ReadonlyMap<string, string>): Task[] {
  return items.map((it) => ({
    id: it.id,
    eventId: null,
    event: NO_EVENT,
    schedule: '',
    title: it.title,
    description: '',
    parentTask: null,
    part: null,
    startsOn: null,
    due: it.dueOn,
    late: isLate(it),
    who: it.assigneeId ? (userNameById.get(it.assigneeId) ?? '') : '',
    assigneeId: it.assigneeId,
    createdBy: userNameById.get(it.createdBy) ?? '',
    createdById: it.createdBy,
    status: it.status,
    cancelReason: it.cancelReason,
    version: it.version,
  }));
}

/** 행사 필터: 전체, 행사 없는 할 일, 특정 행사. */
export const matchesEvent = (task: Pick<Task, 'eventId'>, filter: string): boolean =>
  filter === ALL || (filter === NO_EVENT ? task.eventId === null : task.eventId === filter);

/** 이름이 같은 사람은 이메일을 붙여 구분한다. */
export function assigneeOptions(people: readonly { id: string; name: string; email: string }[]): AssigneeOption[] {
  const count = new Map<string, number>();
  for (const p of people) count.set(p.name, (count.get(p.name) ?? 0) + 1);
  return people.map((p) => ({ id: p.id, label: count.get(p.name)! > 1 ? `${p.name} (${p.email})` : p.name })).sort((a, b) => a.label.localeCompare(b.label, 'ko'));
}

/**
 * 할 일 캘린더에 그릴 할 일: 완료·취소가 아니고 날짜가 있는 것. 시작일과 마감일이 모두 있으면 그 기간, 하나만 있으면 그 날 하루다.
 * undated는 날짜가 없어 그리지 못한 할 일 수다.
 */
export function calendarTasks(tasks: readonly Task[]): { dated: { task: Task; start: string; end: string }[]; undated: number } {
  const open = tasks.filter((t) => t.status !== '완료' && t.status !== '취소');
  const dated = open.flatMap((task) => {
    const end = task.due ?? task.startsOn;
    if (!end) return [];
    return [{ task, start: task.startsOn && task.startsOn < end ? task.startsOn : end, end }];
  });
  return { dated, undated: open.length - dated.length };
}
