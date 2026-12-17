import { Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { createGeneralTaskBody, updateGeneralTaskBody, type CreateGeneralTaskBody, type UpdateGeneralTaskBody } from '@miceplans/contracts';
import { Auth, type AuthUser } from '../common/auth';
import { Returns } from '../common/openapi';
import { ZodBody } from '../common/zod';
import { GeneralTasksService } from './general-tasks.service';

@ApiTags('general-tasks')
@Controller('general-tasks')
export class GeneralTasksController {
  constructor(@Inject(GeneralTasksService) private readonly tasks: GeneralTasksService) {}

  @Get()
  @ApiOperation({ summary: '행사 없는 할 일 목록 (내부 직원)' })
  @Returns('GeneralTaskDto', { array: true })
  list(@Auth() user: AuthUser) {
    return this.tasks.list(user);
  }

  @Post()
  @ApiOperation({ summary: '행사 없는 할 일 추가 (내부 직원)' })
  @Returns('GeneralTaskDto', { created: true })
  create(@Auth() user: AuthUser, @ZodBody(createGeneralTaskBody) body: CreateGeneralTaskBody) {
    return this.tasks.create(user, body);
  }

  @Patch(':id')
  @ApiOperation({ summary: '행사 없는 할 일 수정 (만든 사람·Super Admin, 담당자는 상태만, 담당자·마감일은 version 검사)' })
  @Returns('GeneralTaskDto')
  update(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ZodBody(updateGeneralTaskBody) body: UpdateGeneralTaskBody) {
    return this.tasks.update(user, id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: '행사 없는 할 일 삭제 (soft delete, 만든 사람·Super Admin)' })
  remove(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tasks.remove(user, id);
  }
}
