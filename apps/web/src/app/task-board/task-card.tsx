'use client';

import { avatarTone, fmtDue, type Task } from './task-board-model';

const A = '/assets/task-board';

export function TaskCard({
  task,
  dim,
  strike,
  canEdit,
  canComplete,
  onOpen,
  onEdit,
  onComplete,
  onDelete,
}: {
  task: Task;
  dim?: boolean;
  strike?: boolean;
  canEdit: boolean;
  canComplete: boolean;
  /** 카드를 누르면 상세를 연다. */
  onOpen: () => void;
  onEdit: () => void;
  onComplete: () => void;
  onDelete: () => void;
}) {
  return (
    <article
      onClick={onOpen}
      className="flex w-full shrink-0 cursor-pointer flex-col items-start gap-[8px] rounded-md bg-surface p-[12px]"
    >
      <div className="flex w-full min-w-0 flex-col items-start gap-[4px]">
        <span title={task.event} className={`h-[22px] max-w-full truncate rounded-xs px-[7px] text-sm font-medium leading-[22px] ${task.eventId ? 'bg-brand-tint text-brand' : 'bg-surface-chip text-fg-secondary'}`}>
          {task.event}
        </span>
        {task.schedule ? (
          <span title={task.schedule} className="max-w-full truncate text-sm text-fg-secondary">
            {task.schedule}
          </span>
        ) : null}
      </div>
      {/* 키보드로도 열 수 있게 제목은 버튼이다. 클릭은 카드(article)가 받는다. */}
      <button type="button" aria-haspopup="dialog" className={`w-full text-left text-lg font-semibold leading-[1.35] ${dim ? 'text-fg-secondary' : 'text-fg'} ${strike ? 'line-through' : ''}`}>
        <span title={task.title} className="line-clamp-3 [overflow-wrap:anywhere]">{task.title}</span>
      </button>
      {task.status === '취소' && task.cancelReason ? (
        <p title={task.cancelReason} className="m-0 line-clamp-3 w-full rounded-xs bg-surface-sidebar px-[8px] py-[6px] text-base text-fg-secondary [overflow-wrap:anywhere]">
          사유: {task.cancelReason}
        </p>
      ) : null}
      <div className="flex w-full flex-wrap items-center gap-[6px]">
        {task.due ? (
          <>
            <img alt="" src={`${A}/${task.late ? 'due-late' : 'due'}.svg`} className="size-[14px]" />
            <span className={`text-base whitespace-nowrap ${task.late ? 'text-error-delay' : 'text-fg-secondary'}`}>{fmtDue(task.due)}</span>
            {task.late ? <span className="text-sm font-semibold whitespace-nowrap text-error-delay">지연</span> : null}
          </>
        ) : (
          <span className="text-sm whitespace-nowrap text-fg-secondary">마감일 없음</span>
        )}
        <div className="h-px min-w-px flex-1" />
        <span className={`flex h-[24px] items-center justify-center rounded-lg px-[8px] text-sm font-semibold whitespace-nowrap ${avatarTone(task.who || '?')}`}>
          {task.who || '미배정'}
        </span>
      </div>
      {canEdit || canComplete ? (
        <div onClick={(e) => e.stopPropagation()} className="flex w-full cursor-default items-center gap-[6px] border-t border-solid border-border pt-[6px]">
          {canComplete ? (
            <button
              type="button"
              onClick={onComplete}
              className="flex h-[24px] items-center rounded-xs bg-brand-tint px-[8px] text-sm font-medium whitespace-nowrap text-brand hover:opacity-80"
            >
              완료
            </button>
          ) : null}
          <div className="h-px min-w-px flex-1" />
          {canEdit ? (
            <>
              <button
                type="button"
                onClick={onEdit}
                className="flex h-[24px] items-center rounded-xs bg-surface-chip px-[8px] text-sm whitespace-nowrap text-fg-secondary hover:text-fg"
              >
                수정
              </button>
              <button
                type="button"
                onClick={onDelete}
                className="flex h-[24px] items-center rounded-xs bg-surface-chip px-[8px] text-sm whitespace-nowrap text-fg-secondary hover:text-error-delay"
              >
                삭제
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
