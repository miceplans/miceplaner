import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { isoTs } from './sql';
import { leaveDays, type LeaveKind, type LeaveStatus } from '@miceplans/domain';

export type LeaveRow = { id: string; userId: string; date: string; kind: LeaveKind; days: number; reason: string; substituteId: string | null; createdAt: string };

const COLUMNS = `id, user_id AS "userId", to_char(leave_date, 'YYYY-MM-DD') AS date, kind, days::float8 AS days, reason, substitute_id AS "substituteId", ${isoTs('created_at', 'createdAt')}`;

/** 내부 직원은 모두의 승인된 사용 내역을 본다. 반려된 것은 listLeaveSlips로만 본다. month(1~12)를 주면 그 달만 돌려준다. */
export async function listLeave(client: PoolClient, year: number, month?: number): Promise<LeaveRow[]> {
  const start = month === undefined ? `${year}-01-01` : `${year}-${String(month).padStart(2, '0')}-01`;
  const end = month === undefined
    ? `${year + 1}-01-01`
    : month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const { rows } = await client.query<LeaveRow>(
    `SELECT ${COLUMNS} FROM leave_requests WHERE status = 'approved' AND leave_date >= $1::date AND leave_date < $2::date ORDER BY leave_date, user_id`,
    [start, end],
  );
  return rows;
}

export type LeaveBalanceRow = { userId: string; name: string; jobTitle: string; total: number; used: number; monthly: number[]; compEarned: number; compUsed: number };

/** 직원별 연차 사용 현황. 대휴는 연차 사용 일수에서 제외한다. */
export async function leaveBalances(client: PoolClient, year: number): Promise<LeaveBalanceRow[]> {
  const start = `${year}-01-01`;
  const end = `${year + 1}-01-01`;
  const { rows } = await client.query(
    `SELECT u.id AS "userId", u.name, u.job_title AS "jobTitle", u.annual_leave_days::float8 AS total,
       coalesce(sum(l.days) FILTER (WHERE l.kind <> 'comp'), 0)::float8 AS used,
       array(SELECT coalesce(sum(l2.days), 0)::float8 FROM generate_series(1, 12) m
             LEFT JOIN leave_requests l2 ON l2.user_id = u.id AND l2.kind <> 'comp' AND l2.deleted_at IS NULL AND l2.status = 'approved'
               AND l2.leave_date >= make_date($1, m, 1) AND l2.leave_date < make_date($1, m, 1) + interval '1 month' GROUP BY m ORDER BY m) AS monthly,
       coalesce(sum(l.days) FILTER (WHERE l.kind = 'comp'), 0)::float8 AS "compUsed",
       coalesce(w.days, 0)::float8 AS "compEarned"
     FROM users u LEFT JOIN leave_requests l ON l.user_id = u.id AND l.deleted_at IS NULL AND l.status = 'approved' AND l.leave_date >= $2::date AND l.leave_date < $3::date
     LEFT JOIN weekend_work_year_counts($1::int) w ON w.user_id = u.id
     GROUP BY u.id, w.days ORDER BY u.name`,
    [year, start, end],
  );
  return rows;
}

/** 본인 명의로만 신청된다 (RLS). 한 번에 낸 날짜는 requestId로 묶는다. 잔여 일수 초과는 DB가 check_violation으로 거부한다. */
export async function requestLeave(client: PoolClient, userId: string, kind: LeaveKind, dates: string[], detail: { reason?: string; substituteId?: string | null } = {}, requestId: string = randomUUID()): Promise<LeaveRow[]> {
  const out: LeaveRow[] = [];
  for (const date of dates) {
    const { rows } = await client.query<LeaveRow>(
      `INSERT INTO leave_requests (user_id, leave_date, kind, days, reason, substitute_id, request_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
      [userId, date, kind, leaveDays(kind), detail.reason ?? '', detail.substituteId ?? null, requestId],
    );
    out.push(rows[0]!);
  }
  return out;
}

/** 취소는 soft delete다. 본인 것이 아니면 false. */
export async function cancelLeave(client: PoolClient, id: string): Promise<boolean> {
  const { rows } = await client.query<{ ok: boolean }>('SELECT cancel_leave_request($1) AS ok', [id]);
  return rows[0]!.ok;
}

export async function setWeekendWork(client: PoolClient, userId: string, date: string, worked: boolean): Promise<void> {
  if (worked) await client.query(`INSERT INTO weekend_work (user_id, work_date) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [userId, date]);
  else await client.query(`DELETE FROM weekend_work WHERE user_id = $1 AND work_date = $2`, [userId, date]);
}

export async function listWeekendWork(client: PoolClient): Promise<string[]> {
  const { rows } = await client.query<{ d: string }>(`SELECT to_char(work_date, 'YYYY-MM-DD') AS d FROM weekend_work ORDER BY work_date`);
  return rows.map((r) => r.d);
}

/** 그 달의 주말 근무자. weekend_work는 RLS로 본인 것만 읽히므로 이름표만 돌려주는 DB 함수를 쓴다. */
export async function listWeekendWorkers(client: PoolClient, year: number, month: number): Promise<{ userId: string; date: string }[]> {
  const { rows } = await client.query<{ userId: string; date: string }>(
    `SELECT user_id AS "userId", to_char(work_date, 'YYYY-MM-DD') AS date
     FROM weekend_work_between(make_date($1::int, $2::int, 1), (make_date($1::int, $2::int, 1) + interval '1 month')::date)`,
    [year, month],
  );
  return rows;
}

export type LeaveSlipRow = {
  id: string; userId: string; kind: LeaveKind; startDate: string; endDate: string; days: number; reason: string; substituteId: string | null;
  status: LeaveStatus; createdAt: string; decidedAt: string | null;
};

/** 최근 접수된 휴무계를 제출 단위로 묶어 돌려준다. userId를 주면 그 사람 것만 본다. 반려된 남의 휴무계는 RLS가 Super Admin에게만 보여 준다. */
export async function listLeaveSlips(client: PoolClient, opts: { userId?: string; id?: string; limit?: number } = {}): Promise<LeaveSlipRow[]> {
  const { rows } = await client.query<LeaveSlipRow>(
    `SELECT s.id, s.user_id AS "userId", s.kind, s."startDate", s."endDate", s.days, s.reason, s.substitute_id AS "substituteId", s.status,
       ${isoTs('s.created_at', 'createdAt')}, ${isoTs('s.decided_at', 'decidedAt')}
     FROM (
       SELECT request_id AS id, user_id, kind, to_char(min(leave_date), 'YYYY-MM-DD') AS "startDate", to_char(max(leave_date), 'YYYY-MM-DD') AS "endDate",
         sum(days)::float8 AS days, reason, substitute_id, status, created_at, decided_at
       FROM leave_requests WHERE ($1::uuid IS NULL OR user_id = $1) AND ($3::uuid IS NULL OR request_id = $3)
       GROUP BY request_id, user_id, kind, reason, substitute_id, status, created_at, decided_at
     ) s ORDER BY s.created_at DESC, s.id LIMIT $2`,
    [opts.userId ?? null, opts.limit ?? 100, opts.id ?? null],
  );
  return rows;
}

/** 휴무계를 제출한 트랜잭션에서 Super Admin에게 알림을 남기고 받은 사람을 돌려준다. */
export async function notifyLeaveRequest(client: PoolClient, requestId: string): Promise<string[]> {
  const { rows } = await client.query<{ id: string }>('SELECT notify_leave_request($1) AS id', [requestId]);
  return rows.map((r) => r.id);
}

/** 반려하고 신청자 ID를 돌려준다. 없거나 이미 반려·취소됐으면 null. 감사 로그와 신청자 알림은 DB 함수가 남긴다. */
export async function rejectLeaveRequest(client: PoolClient, requestId: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string | null }>('SELECT reject_leave_request($1) AS id', [requestId]);
  return rows[0]!.id;
}
