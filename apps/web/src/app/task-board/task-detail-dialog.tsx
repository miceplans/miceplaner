'use client';

import { useEffect, type ReactNode } from 'react';
import { Button, Dialog } from '@miceplans/ui';
import { fmtFullDate, fmtPeriod, type Task } from './task-board-model';

export type TaskDetailEvent = { startDate: string; endDate: string; place: string; clientName: string | null };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-[12px] text-base">
      <dt className="w-[64px] shrink-0 text-fg-secondary">{label}</dt>
      <dd className="m-0 min-w-0 flex-1 break-words text-fg">{children}</dd>
    </div>
  );
}

/** 할 일을 눌렀을 때 어느 행사의 무슨 일인지 보여 주는 창. */
export function TaskDetailDialog({
  task,
  event,
  canEdit,
  canComplete,
  onEdit,
  onComplete,
  onDelete,
  onClose,
}: {
  task: Task;
  event?: TaskDetailEvent;
  canEdit: boolean;
  canComplete: boolean;
  onEdit?: () => void;
  onComplete?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const heading = 'm-0 text-sm font-semibold text-fg-secondary';
  return (
    <Dialog onClose={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`할 일 상세: ${task.title}`}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-[460px] max-w-full flex-col gap-[16px] overflow-y-auto rounded-lg bg-surface p-[20px] shadow-card"
      >
        <div className="flex items-start gap-[12px]">
          <h2 className="m-0 min-w-0 flex-1 text-lg font-semibold break-words text-fg">{task.title}</h2>
          <button type="button" autoFocus aria-label="닫기" onClick={onClose} className="shrink-0 px-[4px] text-lg text-fg-secondary hover:text-fg">
            ×
          </button>
        </div>

        <section className="flex flex-col gap-[8px] rounded-md bg-surface-sidebar p-[14px]">
          <h3 className={heading}>행사</h3>
          {task.eventId ? (
            <a href={`/events/detail?id=${encodeURIComponent(task.eventId)}`} className="text-base font-semibold break-words text-brand hover:underline">
              {task.event} →
            </a>
          ) : (
            <span className="text-base text-fg-secondary">{task.event}</span>
          )}
          {event ? (
            <dl className="m-0 flex flex-col gap-[6px]">
              {event.clientName ? <Row label="고객사">{event.clientName}</Row> : null}
              <Row label="기간">{fmtPeriod(event.startDate, event.endDate)}</Row>
              {event.place ? <Row label="장소">{event.place}</Row> : null}
            </dl>
          ) : null}
        </section>

        <section className="flex flex-col gap-[8px]">
          <h3 className={heading}>할 일</h3>
          <dl className="m-0 flex flex-col gap-[6px]">
            {task.schedule ? <Row label="일정">{task.schedule}</Row> : null}
            {task.parentTask ? <Row label="상위 할 일">{task.parentTask}</Row> : null}
            <Row label="상태">{task.status}</Row>
            {task.status === '취소' ? (
              <Row label="취소 사유">
                <span className="whitespace-pre-wrap">{task.cancelReason || '적지 않음'}</span>
              </Row>
            ) : null}
            {task.part ? <Row label="파트">{task.part}</Row> : null}
            <Row label="담당자">{task.who || '미배정'}</Row>
            {task.startsOn ? <Row label="시작일">{fmtFullDate(task.startsOn)}</Row> : null}
            <Row label="마감일">
              {task.due ? (
                <span className={task.late ? 'text-error-delay' : ''}>
                  {fmtFullDate(task.due)}
                  {task.late ? ' (지연)' : ''}
                </span>
              ) : (
                '없음'
              )}
            </Row>
            <Row label="작성자">{task.createdBy || '-'}</Row>
            {task.description.trim() ? (
              <Row label="설명">
                <span className="whitespace-pre-wrap">{task.description}</span>
              </Row>
            ) : null}
          </dl>
        </section>

        <div className="flex items-center justify-end gap-[8px]">
          {canEdit ? (
            <>
              <Button variant="secondary" onClick={onDelete}>삭제</Button>
              <Button variant="secondary" onClick={onEdit}>수정</Button>
            </>
          ) : null}
          {canComplete ? <Button onClick={onComplete}>완료</Button> : null}
          {!canEdit && !canComplete ? <Button variant="secondary" onClick={onClose}>닫기</Button> : null}
        </div>
      </div>
    </Dialog>
  );
}
