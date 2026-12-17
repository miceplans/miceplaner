import { z } from 'zod';
import { expectedVersion, isoDate, isoDateTime, uuid } from './common';
import { cancelReason, itemStatus } from './event-item';

// 행사 없는 할 일 (명세 F-03). 제안서처럼 행사에 속하지 않는 업무다. 내부 직원만 본다.

export const generalTaskDto = z.object({
  id: uuid, title: z.string(), status: itemStatus, cancelReason: z.string(), dueOn: isoDate.nullable(), assigneeId: uuid.nullable(),
  version: z.number().int().positive(), createdBy: uuid, completedAt: isoDateTime.nullable(), createdAt: isoDateTime, updatedAt: isoDateTime,
});
export type GeneralTaskDto = z.infer<typeof generalTaskDto>;

const explained = (v: { status?: string; cancelReason?: string }) => v.status !== '취소' || !!v.cancelReason;
const explainIssue = { message: '[400] 취소 사유를 입력해 주세요.', path: ['cancelReason'] };
const title = z.string().trim().min(1).max(200);

export const createGeneralTaskBody = z
  .object({
    title,
    status: itemStatus.default('할 일'),
    cancelReason: cancelReason.default(''),
    dueOn: isoDate.nullable().default(null),
    /** 재직 중인 내부 직원. 검증은 DB가 한다. */
    assigneeId: uuid.nullable().default(null),
  })
  .refine(explained, explainIssue);
export type CreateGeneralTaskBody = z.infer<typeof createGeneralTaskBody>;

/** 제목·상태는 마지막 저장 우선, 담당자·마감일은 expectedVersion으로 충돌을 확인한다. */
export const updateGeneralTaskBody = z
  .object({ title, status: itemStatus, cancelReason, dueOn: isoDate.nullable(), assigneeId: uuid.nullable(), expectedVersion })
  .partial()
  .refine(explained, explainIssue)
  .refine((v) => (v.dueOn === undefined && v.assigneeId === undefined) || v.expectedVersion !== undefined, { message: '담당자·마감일을 바꾸려면 expectedVersion이 필요하다', path: ['expectedVersion'] });
export type UpdateGeneralTaskBody = z.infer<typeof updateGeneralTaskBody>;
