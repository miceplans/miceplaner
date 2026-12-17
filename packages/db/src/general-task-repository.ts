import type { PoolClient } from 'pg';
import type { ItemStatus } from '@miceplans/domain';
import { isoTs } from './sql';

export type GeneralTaskRow = {
  id: string; title: string; status: ItemStatus; cancelReason: string; dueOn: string | null; assigneeId: string | null;
  version: number; createdBy: string; completedAt: string | null; createdAt: string; updatedAt: string;
};

const COLUMNS = `id, title, status, cancel_reason AS "cancelReason", to_char(due_on, 'YYYY-MM-DD') AS "dueOn", assignee_id AS "assigneeId",
  version, created_by AS "createdBy", ${isoTs('completed_at', 'completedAt')}, ${isoTs('created_at', 'createdAt')}, ${isoTs('updated_at', 'updatedAt')}`;

export async function listGeneralTasks(client: PoolClient): Promise<GeneralTaskRow[]> {
  const { rows } = await client.query<GeneralTaskRow>(`SELECT ${COLUMNS} FROM general_tasks ORDER BY created_at, id`);
  return rows;
}

export async function getGeneralTask(client: PoolClient, id: string): Promise<GeneralTaskRow | undefined> {
  const { rows } = await client.query<GeneralTaskRow>(`SELECT ${COLUMNS} FROM general_tasks WHERE id = $1`, [id]);
  return rows[0];
}

export type NewGeneralTask = { title: string; status?: ItemStatus; cancelReason?: string; dueOn?: string | null; assigneeId?: string | null };

export async function createGeneralTask(client: PoolClient, actorId: string, task: NewGeneralTask): Promise<GeneralTaskRow> {
  const { rows } = await client.query<GeneralTaskRow>(
    `INSERT INTO general_tasks (title, status, cancel_reason, due_on, assignee_id, created_by) VALUES ($1, coalesce($2, '할 일'), $3, $4, $5, $6) RETURNING ${COLUMNS}`,
    [task.title, task.status ?? null, task.cancelReason ?? '', task.dueOn ?? null, task.assigneeId ?? null, actorId],
  );
  const row = rows[0]!;
  if (row.assigneeId) await notify(client, row.id, 'assigned');
  return row;
}

export type GeneralTaskPatch = Partial<NewGeneralTask>;

/**
 * expectedVersion을 주면 다를 때 null(충돌)을 돌려준다. 담당자 변경은 감사 로그와 알림, 마감일 변경은 담당자 알림을 남긴다.
 * before는 같은 트랜잭션에서 읽은 변경 전 값이다.
 */
export async function updateGeneralTask(client: PoolClient, actorId: string, before: GeneralTaskRow, patch: GeneralTaskPatch, expectedVersion?: number): Promise<GeneralTaskRow | null> {
  const sets = ['version = version + 1'];
  const vals: unknown[] = [before.id];
  const put = (column: string, value: unknown) => { vals.push(value); sets.push(`${column} = $${vals.length}`); };
  if (patch.title !== undefined) put('title', patch.title);
  if (patch.status !== undefined) {
    put('status', patch.status);
    put('cancel_reason', patch.status === '취소' ? patch.cancelReason ?? '' : '');
  }
  if (patch.dueOn !== undefined) put('due_on', patch.dueOn);
  if (patch.assigneeId !== undefined) put('assignee_id', patch.assigneeId);
  let where = 'id = $1';
  if (expectedVersion !== undefined) { vals.push(expectedVersion); where += ` AND version = $${vals.length}`; }
  const { rows } = await client.query<GeneralTaskRow>(`UPDATE general_tasks SET ${sets.join(', ')} WHERE ${where} RETURNING ${COLUMNS}`, vals);
  const row = rows[0];
  if (!row) return null;
  if (row.assigneeId !== before.assigneeId) {
    await client.query(`INSERT INTO audit_log (actor_id, action, detail) VALUES ($1, 'task.assignee.change', $2)`, [actorId, JSON.stringify({ taskId: row.id, assigneeId: row.assigneeId })]);
    if (row.assigneeId) await notify(client, row.id, 'assigned');
  } else if (row.dueOn !== before.dueOn && row.assigneeId) await notify(client, row.id, 'schedule_changed');
  return row;
}

export async function softDeleteGeneralTask(client: PoolClient, id: string): Promise<boolean> {
  const { rows } = await client.query<{ ok: boolean }>('SELECT soft_delete_general_task($1) AS ok', [id]);
  return rows[0]!.ok;
}

async function notify(client: PoolClient, id: string, kind: 'assigned' | 'schedule_changed') {
  await client.query('SELECT notify_general_task($1, $2)', [id, kind]);
}
