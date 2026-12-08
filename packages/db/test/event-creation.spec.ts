import pg from 'pg';
import { eventListItemDto, notificationDto } from '@miceplans/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addEventMember, changeEventMemberRole, createEvent, eventRole, getEvent, listEventMembers, listNotifications, removeEventMember, changeEventPm, withContext, type DbContext,
} from '../src';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = { staff: id(6011), member: id(6012), admin: id(6013), client: id(6014) };
const CO = id(6201);

const ctx = (userId: string, role: DbContext['role']): DbContext => ({ workspaceId: 'w1', userId, role });
const as = {
  staff: ctx(U.staff, 'staff'),
  member: ctx(U.member, 'member'),
  admin: ctx(U.admin, 'super_admin'),
  client: ctx(U.client, 'client'),
};

let app: pg.Pool;
let admin: pg.Pool;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: process.env.TEST_PG_ADMIN_URL });
  await admin.query(
    `INSERT INTO users (id, name, email, role, annual_leave_days) VALUES
       ($1, 'staff', 'create-staff@x.test', 'staff', 3), ($2, 'member', 'create-member@x.test', 'staff', 3),
       ($3, 'admin', 'create-admin@x.test', 'super_admin', 3), ($4, 'client', 'create-client@x.test', 'client', 3)`,
    [U.staff, U.member, U.admin, U.client],
  );
  await admin.query(`INSERT INTO clients (id, name) VALUES ($1, '행사생성 고객사')`, [CO]);
  app = new pg.Pool({ connectionString: process.env.TEST_PG_APP_URL });
});
afterAll(async () => { await app.end(); await admin.end(); });

const newEvent = (c: DbContext, name: string) =>
  withContext(app, c, (db) => createEvent(db, { clientId: CO, name, startDate: '2026-09-10', endDate: '2026-09-12' }));

describe('행사 생성 (F-02)', () => {
  it('Staff는 행사를 만들고 자신이 PM으로 등록되며 감사 로그가 남는다', async () => {
    const event = await newEvent(as.staff, '신규 행사');
    expect(event).toMatchObject({ clientId: CO, name: '신규 행사', status: '진행중', createdBy: U.staff });
    expect(eventListItemDto.parse(event)).toMatchObject({ clientName: '행사생성 고객사', pmName: 'staff', amName: null });
    expect(await withContext(app, as.staff, (db) => listEventMembers(db, event.id))).toEqual([{ eventId: event.id, userId: U.staff, role: 'pm' }]);
    const log = await admin.query(`SELECT action FROM audit_log WHERE event_id = $1`, [event.id]);
    expect(log.rows).toContainEqual({ action: 'event.create' });
  });
  it('색을 보내지 않으면 행사 대표색 팔레트 5색 중 하나를 지정한다', async () => {
    const event = await newEvent(as.staff, '색 자동 지정');
    expect(['#e865a8', '#ec5b56', '#f08253', '#f7c85c', '#8b3bc3', '#4562be', '#66c17f']).toContain(event.color);
  });
  it('Client는 행사를 만들 수 없다', async () => {
    await expect(newEvent(as.client, 'x')).rejects.toThrow(/내부 직원만/);
  });
  it('앱 역할은 events에 직접 INSERT할 수 없다 (생성은 함수 경로만 허용)', async () => {
    await expect(
      withContext(app, as.staff, (db) => db.query(`INSERT INTO events (client_id, name, start_date, end_date) VALUES ($1, 'x', '2026-09-10', '2026-09-11')`, [CO])),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('생성자의 PM 재진입 차단 (0012)', () => {
  it('PM을 넘기고 남겨진 생성자는 멤버가 아니므로 스스로 PM으로 돌아올 수 없다', async () => {
    const event = await newEvent(as.staff, '인수인계');
    await withContext(app, as.staff, (db) => addEventMember(db, U.staff, event.id, U.member, 'member'));
    expect(await withContext(app, as.staff, (db) => changeEventPm(db, event.id, U.member))).toEqual([U.staff]);
    // 새 PM이 생성자를 행사에서 내보낸다.
    await withContext(app, as.member, (db) => removeEventMember(db, U.member, event.id, U.staff));
    await expect(
      withContext(app, as.staff, (db) => db.query(`INSERT INTO event_members VALUES ($1, $2, 'pm')`, [event.id, U.staff])),
    ).rejects.toThrow(/row-level security/);
  });
  it('created_by는 PM이 바뀌어도 유지되고 아무도 바꿀 수 없다', async () => {
    const event = await newEvent(as.staff, '소유자 고정');
    await withContext(app, as.staff, (db) => addEventMember(db, U.staff, event.id, U.member, 'pm'));
    await withContext(app, as.member, (db) => removeEventMember(db, U.member, event.id, U.staff));
    expect((await withContext(app, as.member, (db) => getEvent(db, event.id)))?.createdBy).toBe(U.staff);
    await expect(
      withContext(app, as.member, (db) => db.query(`UPDATE events SET created_by = $2 WHERE id = $1`, [event.id, U.member])),
    ).rejects.toThrow(/created_by는 변경할 수 없다/);
  });
});

describe('PM 변경 (F-02, F-06, 2026-12-03)', () => {
  it('Super Admin이 만든 행사는 Super Admin이 다른 멤버를 PM으로 바꾼다', async () => {
    const event = await newEvent(as.admin, '관리자 행사');
    expect(await withContext(app, as.admin, (db) => listEventMembers(db, event.id))).toEqual([{ eventId: event.id, userId: U.admin, role: 'pm' }]);
    await withContext(app, as.admin, (db) => addEventMember(db, U.admin, event.id, U.staff, 'member'));
    expect(await withContext(app, as.admin, (db) => changeEventPm(db, event.id, U.staff))).toEqual([U.admin]);
    expect(await withContext(app, as.admin, (db) => listEventMembers(db, event.id))).toEqual([
      { eventId: event.id, userId: U.admin, role: 'member' },
      { eventId: event.id, userId: U.staff, role: 'pm' },
    ]);
  });
  it('행사 멤버가 아닌 직원도 PM을 바꿀 수 있고, 새 PM은 멤버가 아니면 추가된다', async () => {
    const event = await newEvent(as.staff, '누구나 변경');
    expect(await withContext(app, as.member, (db) => eventRole(db, event.id))).toBe('staff');
    expect(await withContext(app, as.member, (db) => changeEventPm(db, event.id, U.member))).toEqual([U.staff]);
    expect(await withContext(app, as.member, (db) => listEventMembers(db, event.id))).toEqual([
      { eventId: event.id, userId: U.staff, role: 'member' },
      { eventId: event.id, userId: U.member, role: 'pm' },
    ]);
  });
  it('이미 유일한 PM으로 바꾸면 아무것도 바뀌지 않는다', async () => {
    const event = await newEvent(as.staff, '변경 없음');
    expect(await withContext(app, as.staff, (db) => changeEventPm(db, event.id, U.staff))).toEqual([]);
    const log = await admin.query(`SELECT action FROM audit_log WHERE event_id = $1 AND action = 'member.pm.change'`, [event.id]);
    expect(log.rowCount).toBe(0);
  });
  it('Client는 PM을 바꿀 수 없고, Client 계정은 PM이 될 수 없다', async () => {
    const event = await newEvent(as.staff, 'Client 차단');
    await expect(withContext(app, as.client, (db) => changeEventPm(db, event.id, U.member))).rejects.toThrow(/내부 직원만/);
    await expect(withContext(app, as.staff, (db) => changeEventPm(db, event.id, U.client))).rejects.toThrow(/내부 직원만/);
  });
  it('앱 역할은 비멤버로서 event_members를 직접 바꿀 수 없다 (변경은 함수 경로만 허용)', async () => {
    const event = await newEvent(as.staff, '직접 변경 차단');
    await expect(
      withContext(app, as.member, (db) => db.query(`INSERT INTO event_members VALUES ($1, $2, 'pm')`, [event.id, U.member])),
    ).rejects.toThrow(/row-level security/);
  });
  it('PM 변경은 양쪽에 pm_transferred 알림과 감사 로그를 남기고 멤버 추가 알림은 다시 보내지 않는다', async () => {
    const event = await newEvent(as.staff, '알림 확인');
    await withContext(app, as.staff, (db) => addEventMember(db, U.staff, event.id, U.member, 'am'));
    await withContext(app, as.staff, (db) => changeEventPm(db, event.id, U.member));
    const received = await withContext(app, as.member, (db) => listNotifications(db));
    const given = await withContext(app, as.staff, (db) => listNotifications(db));
    for (const n of [...received, ...given]) expect(notificationDto.parse(n)).toBeDefined();
    expect(received.find((n) => n.kind === 'pm_transferred' && n.eventId === event.id)?.title).toContain('넘겨받았습니다');
    expect(given.find((n) => n.kind === 'pm_transferred' && n.eventId === event.id)?.title).toContain('PM이 바뀌었습니다');
    expect(received.filter((n) => n.kind === 'member_changed' && n.eventId === event.id && n.title.includes('추가'))).toHaveLength(1);
    const log = await admin.query(`SELECT actor_id AS "actorId", detail FROM audit_log WHERE event_id = $1 AND action = 'member.pm.change'`, [event.id]);
    expect(log.rows).toEqual([{ actorId: U.staff, detail: { fromUserIds: [U.staff], toUserId: U.member } }]);
  });
});

describe('디자인 담당 역할 (0023)', () => {
  it('PM이 디자인 담당을 지정하면 목록에 이름이 나오고, 권한은 일반 멤버와 같다', async () => {
    const event = await newEvent(as.staff, '디자인 담당');
    await withContext(app, as.staff, (db) => addEventMember(db, U.staff, event.id, U.member, 'design'));
    const read = await withContext(app, as.staff, (db) => getEvent(db, event.id));
    expect(eventListItemDto.parse(read)).toMatchObject({ pmName: 'staff', amName: null, designName: 'member' });
    // 판정은 member로 해 항목 편집은 되지만 멤버 관리는 못 한다.
    expect(await withContext(app, as.member, (db) => eventRole(db, event.id))).toBe('member');
    await expect(withContext(app, as.member, (db) => addEventMember(db, U.member, event.id, U.admin, 'member'))).rejects.toThrow();
    // 해제하면 일반 멤버로 돌아가고 감사 로그가 남는다.
    await withContext(app, as.staff, (db) => changeEventMemberRole(db, U.staff, event.id, U.member, 'member'));
    expect(eventListItemDto.parse(await withContext(app, as.staff, (db) => getEvent(db, event.id)))).toMatchObject({ designName: null });
    const log = await admin.query(`SELECT action FROM audit_log WHERE event_id = $1`, [event.id]);
    expect(log.rows.map((r) => r.action)).toEqual(expect.arrayContaining(['member.add', 'member.role.change']));
  });
  it('역할이 바뀌면 당사자에게 member_changed 알림이 가고, 같은 역할로 바꾸면 알림이 없다', async () => {
    const event = await newEvent(as.staff, '영상 지정');
    await withContext(app, as.staff, (db) => addEventMember(db, U.staff, event.id, U.member, 'member'));
    await withContext(app, as.staff, (db) => changeEventMemberRole(db, U.staff, event.id, U.member, 'video'));
    await withContext(app, as.staff, (db) => changeEventMemberRole(db, U.staff, event.id, U.member, 'video'));
    const received = await withContext(app, as.member, (db) => listNotifications(db));
    const roleNotices = received.filter((n) => n.kind === 'member_changed' && n.eventId === event.id && n.title.includes('역할 변경'));
    expect(roleNotices.map((n) => n.title)).toEqual(['영상 지정 (역할 변경: 영상 담당)']);
    expect(notificationDto.parse(roleNotices[0])).toBeDefined();
  });
});

describe('행사 목록의 멤버 여부 (홈 캘린더 범위)', () => {
  it('요청한 사용자가 행사 멤버일 때만 isMember가 true다', async () => {
    const event = await newEvent(as.staff, '멤버 여부');
    const read = (c: DbContext) => withContext(app, c, (db) => getEvent(db, event.id)).then((row) => eventListItemDto.parse(row));
    expect((await read(as.staff)).isMember).toBe(true);
    expect((await read(as.admin)).isMember).toBe(false);
    await withContext(app, as.staff, (db) => addEventMember(db, U.staff, event.id, U.admin, 'member'));
    expect((await read(as.admin)).isMember).toBe(true);
  });
});
