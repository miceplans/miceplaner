import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { generalTaskDto, type CreateGeneralTaskBody, type UpdateGeneralTaskBody } from '@miceplans/contracts';
import { createGeneralTask, getGeneralTask, listGeneralTasks, softDeleteGeneralTask, updateGeneralTask, withContext } from '@miceplans/db';
import { canCompleteTask, canEditGeneralTask, canMoveGeneralTask } from '@miceplans/domain';
import type { Pool, PoolClient } from '@miceplans/db';
import { AuthUser, requireInternal } from '../common/auth';
import { assertFound, assertOk, mapDbError, versionConflictError } from '../common/http';
import { REALTIME, type Realtime } from '../realtime/realtime.client';
import { DB_POOL } from '../tokens';

/** 행사 없는 할 일 (명세 F-03). 권한은 여기와 DB(RLS·트리거)에서 모두 확인한다. */
@Injectable()
export class GeneralTasksService {
  constructor(
    @Inject(DB_POOL) private readonly pool: Pool,
    @Inject(REALTIME) private readonly rt: Realtime,
  ) {}

  private run<T>(user: AuthUser, fn: (db: PoolClient) => Promise<T>): Promise<T> {
    requireInternal(user);
    return withContext(this.pool, user, fn).catch((error) => mapDbError(error));
  }

  async list(user: AuthUser) {
    return (await this.run(user, (db) => listGeneralTasks(db))).map((r) => generalTaskDto.parse(r));
  }

  async create(user: AuthUser, body: CreateGeneralTaskBody) {
    const row = await this.run(user, (db) => createGeneralTask(db, user.userId, body));
    if (row.assigneeId && row.assigneeId !== user.userId) this.rt.notification(row.assigneeId);
    return generalTaskDto.parse(row);
  }

  async update(user: AuthUser, id: string, { expectedVersion, ...patch }: UpdateGeneralTaskBody) {
    const { before, row } = await this.run(user, async (db) => {
      const before = assertFound(await getGeneralTask(db, id), '할 일');
      const edits = patch.title !== undefined || patch.dueOn !== undefined || patch.assigneeId !== undefined;
      if (edits ? !canEditGeneralTask(user.role, before.createdBy, user.userId) : !canMoveGeneralTask(user.role, before, user.userId)) {
        throw new ForbiddenException('[403] 할 일은 만든 사람과 담당자만 바꿀 수 있습니다.');
      }
      if (patch.status === '완료' && before.status !== '완료' && !canCompleteTask(user.role, before, user.userId)) {
        throw new ForbiddenException('[403] 완료 처리는 담당자만 할 수 있습니다.');
      }
      const row = await updateGeneralTask(db, user.userId, before, patch, expectedVersion);
      if (!row) throw versionConflictError((await getGeneralTask(db, id))?.version ?? before.version);
      return { before, row };
    });
    if (row.assigneeId && row.assigneeId !== user.userId && (row.assigneeId !== before.assigneeId || row.dueOn !== before.dueOn)) this.rt.notification(row.assigneeId);
    return generalTaskDto.parse(row);
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    await this.run(user, async (db) => {
      const task = assertFound(await getGeneralTask(db, id), '할 일');
      if (!canEditGeneralTask(user.role, task.createdBy, user.userId)) throw new ForbiddenException('[403] 할 일 삭제는 만든 사람만 할 수 있습니다.');
      assertOk(await softDeleteGeneralTask(db, id), '할 일');
    });
  }
}
