import { randomUUID } from 'node:crypto';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { leaveBalanceDto, leaveRecordDto, leaveSlipDto, weekendWorkDto, weekendWorkerDto, type ListLeaveQuery, type ListWeekendWorkersQuery, type RequestLeaveBody, type WeekendWorkBody } from '@miceplans/contracts';
import {
  cancelLeave, leaveBalances, listLeave, listLeaveSlips, listWeekendWork, listWeekendWorkers, notifyLeaveRequest, rejectLeaveRequest, requestLeave, setWeekendWork, withContext,
} from '@miceplans/db';
import { canRejectLeave, weekdaysBetween } from '@miceplans/domain';
import type { Pool } from '@miceplans/db';
import { AuthUser, requireInternal } from '../common/auth';
import { assertFound, assertOk, mapDbError } from '../common/http';
import { REALTIME, type Realtime } from '../realtime/realtime.client';
import { DB_POOL } from '../tokens';

/** 휴가·연차 (명세 F-12). 잔여 일수·중복·주말 규칙은 DB 제약이 강제한다. */
@Injectable()
export class LeaveService {
  constructor(
    @Inject(DB_POOL) private readonly pool: Pool,
    @Inject(REALTIME) private readonly rt: Realtime,
  ) {}

  async list(user: AuthUser, query: ListLeaveQuery) {
    requireInternal(user);
    const rows = await withContext(this.pool, user, (db) => listLeave(db, query.year, query.month)).catch((error) => mapDbError(error));
    return rows.map((r) => leaveRecordDto.parse(r));
  }

  async balances(user: AuthUser, year: number) {
    requireInternal(user);
    const rows = await withContext(this.pool, user, (db) => leaveBalances(db, year)).catch((error) => mapDbError(error));
    return rows.map((r) => leaveBalanceDto.parse(r));
  }

  /** 기간 신청은 평일마다 한 건씩 만들고 한 휴무계로 묶는다. 바로 승인이며 Super Admin 전원에게 알린다. 잔여 일수 부족은 트랜잭션 전체를 롤백한다. */
  async request(user: AuthUser, body: RequestLeaveBody) {
    requireInternal(user);
    const dates = body.kind === 'full' || body.kind === 'comp' ? weekdaysBetween(body.startDate, body.endDate) : [body.startDate];
    const requestId = randomUUID();
    const { rows, recipientIds } = await withContext(this.pool, user, async (db) => {
      const rows = await requestLeave(db, user.userId, body.kind, dates, { reason: body.reason, substituteId: body.substituteId }, requestId);
      return { rows, recipientIds: await notifyLeaveRequest(db, requestId) };
    }).catch((error) => mapDbError(error));
    for (const recipient of recipientIds) this.rt.notification(recipient);
    return rows.map((r) => leaveRecordDto.parse(r));
  }

  /** 취소는 soft delete고 본인 것만 취소할 수 있다 (RLS). */
  async cancel(user: AuthUser, id: string) {
    requireInternal(user);
    const ok = await withContext(this.pool, user, (db) => cancelLeave(db, id)).catch((error) => mapDbError(error));
    assertOk(ok, '휴가 신청');
  }

  async slips(user: AuthUser) {
    requireInternal(user);
    const rows = await withContext(this.pool, user, (db) => listLeaveSlips(db, canRejectLeave(user.role) ? {} : { userId: user.userId })).catch((error) => mapDbError(error));
    return rows.map((r) => leaveSlipDto.parse(r));
  }

  /** 제출한 휴무계를 통째로 반려한다. 사용 일수에서 빠지고 신청자에게 알림이 간다 (명세 F-12). */
  async reject(user: AuthUser, requestId: string) {
    if (!canRejectLeave(user.role)) throw new ForbiddenException('[403] 휴무계 반려는 최고 관리자만 할 수 있습니다.');
    const slip = await withContext(this.pool, user, async (db) => {
      assertFound(await rejectLeaveRequest(db, requestId), '승인된 휴무계');
      const slips = await listLeaveSlips(db, { id: requestId });
      return slips.find((s) => s.status === 'rejected')!;
    }).catch((error) => mapDbError(error));
    this.rt.notification(slip.userId);
    return leaveSlipDto.parse(slip);
  }

  async weekendWorkers(user: AuthUser, query: ListWeekendWorkersQuery) {
    requireInternal(user);
    const rows = await withContext(this.pool, user, (db) => listWeekendWorkers(db, query.year, query.month)).catch((error) => mapDbError(error));
    return rows.map((r) => weekendWorkerDto.parse(r));
  }

  async weekendWork(user: AuthUser) {
    requireInternal(user);
    const dates = await withContext(this.pool, user, (db) => listWeekendWork(db)).catch((error) => mapDbError(error));
    return weekendWorkDto.parse({ dates });
  }

  /** 주말 근무 1일당 대휴 1일이 생긴다 (명세 F-12). */
  async setWeekendWork(user: AuthUser, body: WeekendWorkBody) {
    requireInternal(user);
    const dates = await withContext(this.pool, user, async (db) => {
      await setWeekendWork(db, user.userId, body.date, body.worked);
      return listWeekendWork(db);
    }).catch((error) => mapDbError(error));
    return weekendWorkDto.parse({ dates });
  }
}
