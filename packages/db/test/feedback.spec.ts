import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cancelLeave, createCompanyLink, createGeneralTask, deleteCompanyLink, getGeneralTask, leaveBalances, listCompanyLinks, listGeneralTasks, listLeave, listLeaveSlips,
  listNotifications, listWeekendWorkers, notifyLeaveRequest, rejectLeaveRequest, requestLeave, setWeekendWork, softDeleteGeneralTask, updateCompanyLink,
  updateGeneralTask, withContext, type DbContext,
} from '../src';

const U = { a: randomUUID(), b: randomUUID(), c: randomUUID(), admin: randomUUID(), client: randomUUID() };
const ctx = (userId: string, role: DbContext['role'] = 'staff'): DbContext => ({ workspaceId: 'w1', userId, role });
const as = { a: ctx(U.a), b: ctx(U.b), c: ctx(U.c), admin: ctx(U.admin, 'super_admin'), client: ctx(U.client, 'client') };
let app: pg.Pool;
let admin: pg.Pool;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: process.env.TEST_PG_ADMIN_URL });
  app = new pg.Pool({ connectionString: process.env.TEST_PG_APP_URL });
  for (const [name, id] of Object.entries(U)) {
    await admin.query(`INSERT INTO users (id, name, email, annual_leave_days, role) VALUES ($1, $2, $3, 5, $4)`, [id, `피드백-${name}`, `${id}@x.test`, name === 'admin' ? 'super_admin' : name === 'client' ? 'client' : 'staff']);
  }
});
afterAll(async () => { await app.end(); await admin.end(); });

describe('휴무계 반려 (F-12)', () => {
  const requestId = randomUUID();
  const submit = (id: string, dates: string[]) => withContext(app, as.a, async (db) => {
    const rows = await requestLeave(db, U.a, 'full', dates, { reason: '여행' }, id);
    return { rows, sent: await notifyLeaveRequest(db, id) };
  });

  it('제출하면 바로 승인되고 Super Admin에게만 알림이 간다', async () => {
    const { rows, sent } = await submit(requestId, ['2029-05-07', '2029-05-08']);
    expect(rows).toHaveLength(2);
    expect(sent).toContain(U.admin);
    expect(sent).not.toContain(U.b);
    const [note] = await withContext(app, as.admin, (db) => listNotifications(db));
    expect(note).toMatchObject({ kind: 'leave_requested', title: '[휴무계] 피드백-a · 연차 05.07~05.08 (2일)' });
    expect(await withContext(app, as.admin, (db) => listLeaveSlips(db))).toEqual(expect.arrayContaining([expect.objectContaining({ id: requestId, days: 2, status: 'approved', startDate: '2029-05-07', endDate: '2029-05-08' })]));
  });
  it('알림 함수는 제출한 트랜잭션 밖이나 남이 부를 수 없다', async () => {
    await expect(withContext(app, as.a, (db) => notifyLeaveRequest(db, requestId))).rejects.toThrow(/신청자만/);
    await expect(withContext(app, as.b, (db) => notifyLeaveRequest(db, requestId))).rejects.toThrow(/신청자만/);
  });
  it('Super Admin만 반려하고, 본인은 상태를 직접 바꿀 수 없다', async () => {
    await expect(withContext(app, as.b, (db) => rejectLeaveRequest(db, requestId))).rejects.toThrow(/Super Admin만/);
    await expect(withContext(app, as.a, (db) => rejectLeaveRequest(db, requestId))).rejects.toThrow(/Super Admin만/);
    expect(await withContext(app, as.admin, (db) => rejectLeaveRequest(db, requestId))).toBe(U.a);
    expect(await withContext(app, as.admin, (db) => rejectLeaveRequest(db, requestId))).toBeNull();
    await expect(withContext(app, as.a, (db) => db.query(`UPDATE leave_requests SET status = 'approved' WHERE request_id = $1`, [requestId]))).rejects.toThrow(/Super Admin만/);
    const audit = await admin.query(`SELECT actor_id FROM audit_log WHERE action = 'leave.reject' AND detail->>'requestId' = $1`, [requestId]);
    expect(audit.rows).toEqual([{ actor_id: U.admin }]);
    expect((await withContext(app, as.a, (db) => listNotifications(db)))[0]).toMatchObject({ kind: 'leave_rejected' });
  });
  it('반려분은 내역·사용 일수에서 빠지고 본인과 Super Admin만 본다', async () => {
    expect(await withContext(app, as.a, (db) => listLeave(db, 2029, 5))).toEqual([]);
    expect((await withContext(app, as.a, (db) => leaveBalances(db, 2029))).find((r) => r.userId === U.a)).toMatchObject({ used: 0 });
    const seen = async (c: DbContext) => (await withContext(app, c, (db) => listLeaveSlips(db))).some((s) => s.id === requestId);
    expect([await seen(as.a), await seen(as.admin), await seen(as.b), await seen(as.client)]).toEqual([true, true, false, false]);
    const { rows } = await admin.query(`SELECT id FROM leave_requests WHERE request_id = $1 LIMIT 1`, [requestId]);
    expect(await withContext(app, as.a, (db) => cancelLeave(db, rows[0].id))).toBe(false);
  });
  it('반려된 날짜는 다시 신청할 수 있고 한도는 승인분만으로 센다', async () => {
    await submit(randomUUID(), ['2029-05-07', '2029-05-08', '2029-05-09', '2029-05-10', '2029-05-11']);
    await expect(submit(randomUUID(), ['2029-05-14'])).rejects.toThrow(/잔여 일수/);
  });
});

it('주말 근무자 이름은 내부 직원 모두 보고 Client는 못 본다', async () => {
  await withContext(app, as.a, (db) => setWeekendWork(db, U.a, '2029-06-02', true));
  expect(await withContext(app, as.b, (db) => listWeekendWorkers(db, 2029, 6))).toEqual([{ userId: U.a, date: '2029-06-02' }]);
  expect(await withContext(app, as.b, (db) => listWeekendWorkers(db, 2029, 7))).toEqual([]);
  expect(await withContext(app, as.client, (db) => listWeekendWorkers(db, 2029, 6))).toEqual([]);
});

describe('행사 없는 할 일 (F-03)', () => {
  it('내부 직원이 만들고 보며 Client는 접근할 수 없다', async () => {
    const task = await withContext(app, as.a, (db) => createGeneralTask(db, U.a, { title: '제안서', assigneeId: U.b }));
    expect((await withContext(app, as.c, (db) => listGeneralTasks(db))).map((t) => t.id)).toContain(task.id);
    expect(await withContext(app, as.client, (db) => listGeneralTasks(db))).toEqual([]);
    await expect(withContext(app, as.client, (db) => createGeneralTask(db, U.client, { title: 'x' }))).rejects.toThrow(/row-level security/);
    await expect(withContext(app, as.a, (db) => createGeneralTask(db, U.b, { title: 'x' }))).rejects.toThrow(/row-level security/);
    await expect(withContext(app, as.a, (db) => createGeneralTask(db, U.a, { title: 'x', assigneeId: U.client }))).rejects.toThrow(/내부 직원/);
    expect((await withContext(app, as.b, (db) => listNotifications(db)))[0]).toMatchObject({ kind: 'assigned', title: '제안서', eventId: null });
  });
  it('담당자는 상태만 바꾸고 완료는 담당자만 한다. 취소에는 사유가 있어야 한다', async () => {
    const task = await withContext(app, as.a, (db) => createGeneralTask(db, U.a, { title: '견적', assigneeId: U.b }));
    const patch = (c: DbContext, p: Parameters<typeof updateGeneralTask>[3], v?: number) =>
      withContext(app, c, async (db) => updateGeneralTask(db, c.userId, (await getGeneralTask(db, task.id))!, p, v));
    await expect(patch(as.b, { title: '바꿈' })).rejects.toThrow(/만든 사람만/);
    expect(await patch(as.c, { status: '보류' })).toBeNull();
    await expect(patch(as.a, { status: '완료' })).rejects.toThrow(/담당자만/);
    await expect(patch(as.b, { status: '취소' })).rejects.toThrow(/check constraint/);
    expect(await patch(as.b, { status: '취소', cancelReason: '고객 요청' })).toMatchObject({ status: '취소', cancelReason: '고객 요청' });
    expect(await patch(as.b, { status: '완료' })).toMatchObject({ status: '완료', cancelReason: '', completedAt: expect.any(String) });
    expect(await patch(as.a, { assigneeId: U.c }, 1)).toBeNull();
    expect(await patch(as.admin, { assigneeId: U.c }, 3)).toMatchObject({ assigneeId: U.c });
    const audit = await admin.query(`SELECT actor_id FROM audit_log WHERE action = 'task.assignee.change' AND detail->>'taskId' = $1`, [task.id]);
    expect(audit.rows).toEqual([{ actor_id: U.admin }]);
    expect(await withContext(app, as.c, (db) => softDeleteGeneralTask(db, task.id))).toBe(false);
    expect(await withContext(app, as.a, (db) => softDeleteGeneralTask(db, task.id))).toBe(true);
    expect(await withContext(app, as.a, (db) => getGeneralTask(db, task.id))).toBeUndefined();
  });
});

describe('회사 바로가기 (F-15)', () => {
  it('내부 직원이 보고 Super Admin만 고치며 http(s)만 받는다', async () => {
    const link = { category: '회사 채널', label: '뉴스레터', url: 'https://example.com' };
    await expect(withContext(app, as.a, (db) => createCompanyLink(db, U.a, link))).rejects.toThrow(/row-level security/);
    await expect(withContext(app, as.admin, (db) => createCompanyLink(db, U.admin, { ...link, url: 'javascript:alert(1)' }))).rejects.toThrow(/check constraint/);
    const row = await withContext(app, as.admin, (db) => createCompanyLink(db, U.admin, link));
    expect((await withContext(app, as.a, (db) => listCompanyLinks(db))).map((l) => l.label)).toEqual(expect.arrayContaining(['홈페이지', '공유폴더', '뉴스레터']));
    expect(await withContext(app, as.client, (db) => listCompanyLinks(db))).toEqual([]);
    expect(await withContext(app, as.a, (db) => updateCompanyLink(db, U.a, row.id, link))).toBeUndefined();
    expect(await withContext(app, as.a, (db) => deleteCompanyLink(db, row.id))).toBe(false);
    expect(await withContext(app, as.admin, (db) => deleteCompanyLink(db, row.id))).toBe(true);
  });
});
