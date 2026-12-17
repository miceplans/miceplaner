import { Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { leaveBalancesQuery, listLeaveQuery, listWeekendWorkersQuery, requestLeaveBody, weekendWorkBody, type ListLeaveQuery, type ListWeekendWorkersQuery, type RequestLeaveBody, type WeekendWorkBody } from '@miceplans/contracts';
import { Auth, type AuthUser } from '../common/auth';
import { Returns } from '../common/openapi';
import { ZodBody, ZodQuery } from '../common/zod';
import { LeaveService } from './leave.service';

@ApiTags('leave')
@Controller('leave')
export class LeaveController {
  constructor(@Inject(LeaveService) private readonly leave: LeaveService) {}

  @Get()
  @ApiOperation({ summary: '전 직원 휴가 사용 내역 (낮은 직원 전체 조회)' })
  @Returns('LeaveRecordDto', { array: true })
  list(@Auth() user: AuthUser, @ZodQuery(listLeaveQuery) query: ListLeaveQuery) {
    return this.leave.list(user, query);
  }

  @Get('balances')
  @ApiOperation({ summary: '연차 사용 현황 (used는 대휴 제외, 월별 합계 포함)' })
  @Returns('LeaveBalanceDto', { array: true })
  balances(@Auth() user: AuthUser, @ZodQuery(leaveBalancesQuery) query: { year: number }) {
    return this.leave.balances(user, query.year);
  }

  @Post()
  @ApiOperation({ summary: '휴무계 제출 (본인 명의, 바로 승인, Super Admin에게 알림)' })
  @Returns('LeaveRecordDto', { array: true, created: true })
  request(@Auth() user: AuthUser, @ZodBody(requestLeaveBody) body: RequestLeaveBody) {
    return this.leave.request(user, body);
  }

  @Get('slips')
  @ApiOperation({ summary: '접수된 휴무계 (Super Admin은 전 직원, 그 외는 본인 것, 최근 100건)' })
  @Returns('LeaveSlipDto', { array: true })
  slips(@Auth() user: AuthUser) {
    return this.leave.slips(user);
  }

  @Post('slips/:id/reject')
  @ApiOperation({ summary: '휴무계 반려 (Super Admin, 감사 로그, 신청자 알림)' })
  @Returns('LeaveSlipDto', { created: true })
  reject(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.leave.reject(user, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: '휴가 신청 취소 (soft delete, 본인 것만)' })
  cancel(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.leave.cancel(user, id);
  }

  @Get('weekend-work')
  @ApiOperation({ summary: '내 주말 근무 목록 (대휴 발생 기준)' })
  @Returns('WeekendWorkDto')
  weekendWork(@Auth() user: AuthUser) {
    return this.leave.weekendWork(user);
  }

  @Get('weekend-workers')
  @ApiOperation({ summary: '그 달의 주말 근무자 (내부 직원 전체 조회)' })
  @Returns('WeekendWorkerDto', { array: true })
  weekendWorkers(@Auth() user: AuthUser, @ZodQuery(listWeekendWorkersQuery) query: ListWeekendWorkersQuery) {
    return this.leave.weekendWorkers(user, query);
  }

  @Put('weekend-work')
  @ApiOperation({ summary: '주말 근무 체크·해제 (본인 것만)' })
  @Returns('WeekendWorkDto')
  setWeekendWork(@Auth() user: AuthUser, @ZodBody(weekendWorkBody) body: WeekendWorkBody) {
    return this.leave.setWeekendWork(user, body);
  }
}
