import type { PoolClient } from 'pg';
import { isoTs } from './sql';
import { isRole, type EventStatus, type Role } from '@miceplans/domain';

export type EventRow = {
  id: string; clientId: string; name: string; startDate: string; endDate: string; place: string; status: EventStatus;
  priority: boolean; color: string | null; budget: number | null; publicVisible: boolean; version: number; createdBy: string | null; createdAt: string; updatedAt: string;
  clientName: string; pmName: string | null; amName: string | null; designName: string | null; videoName: string | null;
  /** 요청한 사용자가 이 행사의 멤버(역할 무관)인지 */
  isMember: boolean;
  /** 요청한 사용자의 행사 멤버 역할. 멤버가 아니면 null이다. 화면이 이름 대신 id 기준으로 '내 행사'를 판정할 때 쓴다. */
  myRole: EventMemberRole | null;
};

const COLUMNS = `id, client_id AS "clientId", name, to_char(start_date, 'YYYY-MM-DD') AS "startDate", to_char(end_date, 'YYYY-MM-DD') AS "endDate",
  place, status, priority, color, budget::float8 AS budget, public_visible AS "publicVisible", version, created_by AS "createdBy", ${isoTs('created_at', 'createdAt')}, ${isoTs('updated_at', 'updatedAt')}`;

// 목록·상세는 고객사 이름과 PM·AM·디자인·영상 담당 이름, 요청자의 멤버 여부까지 함께 보여 준다. 고객사는 삭제돼도 행사가
// 사라지지 않게 LEFT JOIN으로 건다(삭제된 고객사는 RLS로 이름이 null이 된다).
const SELECT_COLUMNS = `e.id, e.client_id AS "clientId", e.name, to_char(e.start_date, 'YYYY-MM-DD') AS "startDate", to_char(e.end_date, 'YYYY-MM-DD') AS "endDate",
  e.place, e.status, e.priority, e.color, e.budget::float8 AS budget, e.public_visible AS "publicVisible", e.version, e.created_by AS "createdBy", ${isoTs('e.created_at', 'createdAt')}, ${isoTs('e.updated_at', 'updatedAt')},
  c.name AS "clientName",
  (SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM event_members m JOIN users u ON u.id = m.user_id WHERE m.event_id = e.id AND m.role = 'pm') AS "pmName",
  (SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM event_members m JOIN users u ON u.id = m.user_id WHERE m.event_id = e.id AND m.role = 'am') AS "amName",
  (SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM event_members m JOIN users u ON u.id = m.user_id WHERE m.event_id = e.id AND m.role = 'design') AS "designName",
  (SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM event_members m JOIN users u ON u.id = m.user_id WHERE m.event_id = e.id AND m.role = 'video') AS "videoName",
  EXISTS (SELECT 1 FROM event_members m WHERE m.event_id = e.id AND m.user_id = app_user_id()) AS "isMember",
  (SELECT m.role FROM event_members m WHERE m.event_id = e.id AND m.user_id = app_user_id()) AS "myRole"`;

const FROM = `FROM events e LEFT JOIN clients c ON c.id = e.client_id`;

/** 행사 대표색 팔레트. 웹 `apps/web/src/lib/event-color.ts`, 마이그레이션 0036과 같은 값을 쓴다. */
const EVENT_COLOR_PALETTE = ['#e865a8', '#ec5b56', '#f08253', '#f7c85c', '#8b3bc3', '#4562be', '#66c17f'] as const;
const randomEventColor = () => EVENT_COLOR_PALETTE[Math.floor(Math.random() * EVENT_COLOR_PALETTE.length)]!;

/** 조회 필터는 날짜·고객사·상태다. 권한 밖 행사는 RLS가 걸러낸다. */
export async function listEvents(client: PoolClient, filter: { year?: number; clientId?: string; status?: string }): Promise<EventRow[]> {
  const cond: string[] = [];
  const vals: unknown[] = [];
  if (filter.year !== undefined) {
    vals.push(`${filter.year}-01-01`, `${filter.year + 1}-01-01`);
    cond.push(`e.start_date >= $${vals.length - 1}::date AND e.start_date < $${vals.length}::date`);
  }
  if (filter.clientId) { vals.push(filter.clientId); cond.push(`e.client_id = $${vals.length}`); }
  if (filter.status) { vals.push(filter.status); cond.push(`e.status = $${vals.length}`); }
  const { rows } = await client.query<EventRow>(`SELECT ${SELECT_COLUMNS} ${FROM} ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY e.start_date, e.name`, vals);
  return rows;
}

export async function getEvent(client: PoolClient, id: string): Promise<EventRow | undefined> {
  const { rows } = await client.query<EventRow>(`SELECT ${SELECT_COLUMNS} ${FROM} WHERE e.id = $1`, [id]);
  return rows[0];
}

export type EventPatch = { name?: string; startDate?: string; endDate?: string; place?: string; status?: EventStatus; priority?: boolean; color?: string | null; budget?: number | null };

export type NewEvent = {
  clientId: string; name: string; startDate: string; endDate: string; place?: string; status?: EventStatus;
  priority?: boolean; color?: string | null; budget?: number | null;
};

/**
 * 내부 직원이 만든 행사는 생성자가 최초 PM이 된다. INSERT 정책과 함께
 * create_event_with_pm(0015) 함수 하나로 묶어 RLS 예외 없이 한 트랜잭션으로 처리한다.
 * 생성자는 컨텍스트의 app_user_id()로 정해지므로 호출자가 임의로 지정할 수 없다.
 */
export async function createEvent(client: PoolClient, event: NewEvent): Promise<EventRow> {
  const { rows } = await client.query<{ id: string }>(
    `SELECT create_event_with_pm($1, $2, $3, $4, $5, $6, $7, $8, $9) AS id`,
    [event.clientId, event.name, event.startDate, event.endDate, event.place ?? '', event.status ?? '진행중', event.priority ?? false, event.color ?? randomEventColor(), event.budget ?? null],
  );
  const row = await getEvent(client, rows[0]!.id);
  if (!row) throw new Error('행사 생성 후 조회에 실패했다');
  return row;
}

/** 일반 필드는 마지막 저장 우선이라 version을 받지 않는다. 권한이 없거나 대상이 없으면 undefined다 (RLS). */
export async function updateEvent(client: PoolClient, id: string, patch: EventPatch): Promise<EventRow | undefined> {
  const sets: string[] = ['version = version + 1'];
  const vals: unknown[] = [];
  const put = (column: string, value: unknown) => { vals.push(value); sets.push(`${column} = $${vals.length}`); };
  if (patch.name !== undefined) put('name', patch.name);
  if (patch.startDate !== undefined) put('start_date', patch.startDate);
  if (patch.endDate !== undefined) put('end_date', patch.endDate);
  if (patch.place !== undefined) put('place', patch.place);
  if (patch.status !== undefined) put('status', patch.status);
  if (patch.priority !== undefined) put('priority', patch.priority);
  if (patch.color !== undefined) put('color', patch.color);
  if (patch.budget !== undefined) put('budget', patch.budget);
  vals.push(id);
  const { rows } = await client.query<EventRow>(`UPDATE events SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING ${COLUMNS}`, vals);
  return rows[0];
}

/**
 * 공개 상태는 버전 검사 대상이다 (명세 3.2). version이 다르면 'conflict', 대상이 없거나 권한 밖이면 undefined다.
 * PM·AM 제한은 트리거(events_guard_public_visible)가 DB에서도 강제한다. 변경은 감사 로그에 남긴다.
 */
export async function setEventPublicVisibility(
  client: PoolClient, actorId: string, id: string, publicVisible: boolean, version: number,
): Promise<EventRow | 'conflict' | undefined> {
  const { rows } = await client.query<EventRow>(
    `UPDATE events SET public_visible = $2, version = version + 1, updated_at = now() WHERE id = $1 AND version = $3 AND deleted_at IS NULL RETURNING ${COLUMNS}`,
    [id, publicVisible, version],
  );
  const row = rows[0];
  if (!row) {
    const exists = await client.query(`SELECT 1 FROM events WHERE id = $1 AND deleted_at IS NULL`, [id]);
    return exists.rowCount ? 'conflict' : undefined;
  }
  await client.query(`INSERT INTO audit_log (event_id, actor_id, action, detail) VALUES ($1, $2, 'event.public_visibility.change', $3)`, [id, actorId, JSON.stringify({ publicVisible })]);
  return row;
}

/** 현재 주체의 행사 안 역할. 비멤버 내외 직원은 staff다 (RLS 함수와 같은 규칙). */
export async function eventRole(client: PoolClient, eventId: string): Promise<Role> {
  const { rows } = await client.query<{ role: string }>(`SELECT current_event_role($1) AS role`, [eventId]);
  const role = rows[0]?.role;
  return isRole(role) ? role : 'staff';
}

export type EventMemberRole = 'pm' | 'am' | 'design' | 'video' | 'member';
export type EventMemberRow = { eventId: string; userId: string; role: EventMemberRole };

export async function listEventMembers(client: PoolClient, eventId: string): Promise<EventMemberRow[]> {
  const { rows } = await client.query<EventMemberRow>(`SELECT event_id AS "eventId", user_id AS "userId", role FROM event_members WHERE event_id = $1 ORDER BY role, user_id`, [eventId]);
  return rows;
}

/** 멤버 추가는 PM·AM(과 Super Admin)만 할 수 있다 (RLS). 당사자에게 알림을 남기고 감사 로그를 쓴다. */
export async function addEventMember(client: PoolClient, actorId: string, eventId: string, userId: string, role: EventMemberRole): Promise<EventMemberRow> {
  const { rows } = await client.query<EventMemberRow>(`INSERT INTO event_members (event_id, user_id, role) VALUES ($1, $2, $3) RETURNING event_id AS "eventId", user_id AS "userId", role`, [eventId, userId, role]);
  const row = rows[0]!;
  await client.query(`INSERT INTO audit_log (event_id, actor_id, action, detail) VALUES ($1, $2, 'member.add', $3)`, [eventId, actorId, JSON.stringify({ userId, role })]);
  await notifyMemberChanged(client, eventId, userId, 'add');
  return row;
}

/** 최소 한 명의 PM 유지와 권한은 DB가 검사한다. 당사자에게 알림을 남기고 감사 로그를 쓴다. */
export async function removeEventMember(client: PoolClient, actorId: string, eventId: string, userId: string): Promise<boolean> {
  const { rows } = await client.query<{ role: EventMemberRole }>(`DELETE FROM event_members WHERE event_id = $1 AND user_id = $2 RETURNING role`, [eventId, userId]);
  const row = rows[0];
  if (!row) return false;
  await client.query(`INSERT INTO audit_log (event_id, actor_id, action, detail) VALUES ($1, $2, 'member.remove', $3)`, [eventId, actorId, JSON.stringify({ userId, role: row.role })]);
  await notifyMemberChanged(client, eventId, userId, 'remove');
  return true;
}

/** 역할 변경은 권한 변경이라 감사 로그 대상이다 (명세 3.1). 역할이 실제로 바뀌면 당사자에게 알림을 남긴다. */
export async function changeEventMemberRole(client: PoolClient, actorId: string, eventId: string, userId: string, role: EventMemberRole): Promise<EventMemberRow | undefined> {
  const { rows } = await client.query<EventMemberRow & { previousRole: EventMemberRole }>(
    `WITH prev AS (SELECT role FROM event_members WHERE event_id = $1 AND user_id = $2 FOR UPDATE)
     UPDATE event_members m SET role = $3 FROM prev WHERE m.event_id = $1 AND m.user_id = $2
     RETURNING m.event_id AS "eventId", m.user_id AS "userId", m.role, prev.role AS "previousRole"`,
    [eventId, userId, role],
  );
  const updated = rows[0];
  if (!updated) return undefined;
  const { previousRole, ...row } = updated;
  await client.query(`INSERT INTO audit_log (event_id, actor_id, action, detail) VALUES ($1, $2, 'member.role.change', $3)`, [eventId, actorId, JSON.stringify({ userId, role })]);
  if (previousRole !== role) await notifyMemberChanged(client, eventId, userId, 'role', role);
  return row;
}

/**
 * 행사 PM을 바꾼다. 내부 직원 누구나 할 수 있고(2026-12-03 결정), 새 PM은 멤버가 아니면 추가되며
 * 기존 PM은 일반 멤버가 된다. 권한·감사 로그·알림은 DB 함수 change_event_pm이 한 번에 처리한다.
 * 반환값은 일반 멤버로 바뀐 기존 PM들의 ID다.
 */
export async function changeEventPm(client: PoolClient, eventId: string, toUserId: string): Promise<string[]> {
  const { rows } = await client.query<{ userId: string }>(`SELECT change_event_pm($1, $2) AS "userId"`, [eventId, toUserId]);
  return rows.map((r) => r.userId);
}

/** 지정된 Client 목록. 조회는 행사 관리자만 한다 (RLS). */
export async function listEventClients(client: PoolClient, eventId: string): Promise<string[]> {
  const { rows } = await client.query<{ userId: string }>(`SELECT client_user_id AS "userId" FROM event_clients WHERE event_id = $1 ORDER BY client_user_id`, [eventId]);
  return rows.map((r) => r.userId);
}

/** Client 지정·해제는 감사 로그 대상이다 (명세 3.1). */
export async function setEventClient(client: PoolClient, actorId: string, eventId: string, userId: string, assigned: boolean): Promise<boolean> {
  if (assigned) {
    await client.query(`INSERT INTO event_clients (event_id, client_user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [eventId, userId]);
  } else {
    await client.query(`DELETE FROM event_clients WHERE event_id = $1 AND client_user_id = $2`, [eventId, userId]);
  }
  await client.query(`INSERT INTO audit_log (event_id, actor_id, action, detail) VALUES ($1, $2, 'event.client.change', $3)`, [eventId, actorId, JSON.stringify({ userId, assigned })]);
  return assigned;
}

const MEMBER_ROLE_LABELS: Record<EventMemberRole, string> = { pm: 'PM', am: 'AM', design: '디자인 담당', video: '영상 담당', member: '일반 멤버' };

async function notifyMemberChanged(client: PoolClient, eventId: string, userId: string, change: 'add' | 'remove' | 'role', role?: EventMemberRole) {
  const { rows } = await client.query<{ name: string }>(`SELECT name FROM events WHERE id = $1`, [eventId]);
  const title = rows[0]?.name ?? '행사';
  const label = change === 'add' ? '추가' : change === 'remove' ? '삭제' : `역할 변경: ${MEMBER_ROLE_LABELS[role!]}`;
  await client.query(`INSERT INTO notifications (recipient_id, event_id, kind, title) VALUES ($1, $2, 'member_changed', $3)`, [userId, eventId, `${title} (${label})`]);
}

// ── 사용자·고객사 조회 ──────────────────────────────────────────────────────

export type UserRow = { id: string; name: string; email: string; jobTitle: string; phoneNumber: string | null; birthday: string | null; hireDate: string | null; role: Role; annualLeaveDays: number; employmentStatus: 'active' | 'departed'; joinedAt: string; departedAt: string | null };

const USER_COLUMNS = `id, name, email, job_title AS "jobTitle", phone_number AS "phoneNumber", birthday, to_char(hire_date, 'YYYY-MM-DD') AS "hireDate", role, annual_leave_days::float8 AS "annualLeaveDays", employment_status AS "employmentStatus", ${isoTs('joined_at', 'joinedAt')}, to_char(departed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "departedAt"`;

/**
 * 재직 중인 내부 직원 목록(멤버 초대·담당자 지정·휴가 대체자 등). Client 계정은 넣지 않는다:
 * 담당자 후보에 섞이면 이름이 같은 Client가 골라져 '담당자는 행사 멤버여야 한다'(409)로 거부된다. Client는 listClientAccounts로 본다.
 */
export async function listUsers(client: PoolClient): Promise<UserRow[]> {
  const { rows } = await client.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE employment_status = 'active' AND role <> 'client' ORDER BY name`);
  return rows;
}

export async function listStaffAccounts(client: PoolClient): Promise<UserRow[]> {
  const { rows } = await client.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE role <> 'client' ORDER BY employment_status, name`);
  return rows;
}

export async function updateStaffAccount(client: PoolClient, id: string, patch: { role?: 'super_admin' | 'staff'; employmentStatus?: 'active' | 'departed'; jobTitle?: string; phoneNumber?: string | null; birthday?: string | null; hireDate?: string | null }): Promise<UserRow | undefined> {
  await client.query(`SELECT manage_staff_account($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [id, patch.role ?? null, patch.employmentStatus ?? null, patch.jobTitle ?? null, patch.phoneNumber ?? null, patch.birthday ?? null, patch.hireDate ?? null, patch.phoneNumber !== undefined, patch.birthday !== undefined, patch.hireDate !== undefined]);
  return getUserById(client, id);
}

export async function getUserById(client: PoolClient, id: string): Promise<UserRow | undefined> {
  const { rows } = await client.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0];
}

/** 로그인 시 이메일로 사용자를 찾는다. */
export async function findUserByEmail(client: PoolClient, email: string): Promise<UserRow | undefined> {
  const { rows } = await client.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE email = $1`, [email]);
  return rows[0];
}

/** 가입 시 만든다. 역할은 기본 staff다. */
export async function insertUser(client: PoolClient, user: { id: string; name: string; email: string; passwordHash?: string; role?: 'staff' | 'client' }): Promise<UserRow> {
  const { rows } = await client.query<UserRow>(
    `INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5) RETURNING ${USER_COLUMNS}`,
    [user.id, user.name, user.email, user.passwordHash ?? null, user.role ?? 'staff'],
  );
  return rows[0]!;
}

/** 로그인 검증용. 비밀번호 해시는 이 함수들 밖으로 내보내지 않는다. */
export async function getPasswordHash(client: PoolClient, id: string): Promise<string | null> {
  const { rows } = await client.query<{ hash: string | null }>(`SELECT password_hash AS hash FROM users WHERE id = $1`, [id]);
  return rows[0]?.hash ?? null;
}

/** 비밀번호가 아직 없는 계정에만 설정한다. 동시 가입에서 한쪽만 성공하도록 조건을 UPDATE에 둔다. */
export async function setInitialPasswordHash(client: PoolClient, id: string, hash: string): Promise<boolean> {
  const { rowCount } = await client.query(`UPDATE users SET password_hash = $2 WHERE id = $1 AND password_hash IS NULL`, [id, hash]);
  return rowCount === 1;
}

/** 본인 행만 바꿀 수 있다(RLS users_update). 반영 여부를 돌려준다. */
export async function setPasswordHash(client: PoolClient, id: string, hash: string): Promise<boolean> {
  const { rowCount } = await client.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [id, hash]);
  return rowCount === 1;
}

/** 이름이 바뀌었을 때만 동기화한다. 역할은 바꾸지 않는다. */
export async function updateUserName(client: PoolClient, id: string, name: string): Promise<UserRow | undefined> {
  const { rows } = await client.query<UserRow>(`UPDATE users SET name = $2 WHERE id = $1 RETURNING ${USER_COLUMNS}`, [id, name]);
  return rows[0];
}

export type ClientRow = { id: string; name: string };

export async function listClients(client: PoolClient): Promise<ClientRow[]> {
  const { rows } = await client.query<ClientRow>(`SELECT id, name FROM clients ORDER BY name`);
  return rows;
}

/** 가져오기와 같은 clients_insert 정책(is_internal)으로 새 고객사를 만든다. */
export async function createClient(client: PoolClient, name: string): Promise<ClientRow> {
  const { rows } = await client.query<ClientRow>(`INSERT INTO clients (name) VALUES ($1) RETURNING id, name`, [name]);
  return rows[0];
}
