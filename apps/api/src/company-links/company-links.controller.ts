import { Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { saveCompanyLinkBody, type SaveCompanyLinkBody } from '@miceplans/contracts';
import { Auth, type AuthUser } from '../common/auth';
import { Returns } from '../common/openapi';
import { ZodBody } from '../common/zod';
import { CompanyLinksService } from './company-links.service';

@ApiTags('company-links')
@Controller('company-links')
export class CompanyLinksController {
  constructor(@Inject(CompanyLinksService) private readonly links: CompanyLinksService) {}

  @Get()
  @ApiOperation({ summary: '회사 바로가기 목록 (내부 직원)' })
  @Returns('CompanyLinkDto', { array: true })
  list(@Auth() user: AuthUser) {
    return this.links.list(user);
  }

  @Post()
  @ApiOperation({ summary: '회사 바로가기 추가 (Super Admin)' })
  @Returns('CompanyLinkDto', { created: true })
  create(@Auth() user: AuthUser, @ZodBody(saveCompanyLinkBody) body: SaveCompanyLinkBody) {
    return this.links.create(user, body);
  }

  @Put(':id')
  @ApiOperation({ summary: '회사 바로가기 수정 (Super Admin, 마지막 저장 우선)' })
  @Returns('CompanyLinkDto')
  update(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ZodBody(saveCompanyLinkBody) body: SaveCompanyLinkBody) {
    return this.links.update(user, id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: '회사 바로가기 삭제 (Super Admin, soft delete, 감사 로그)' })
  remove(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.links.remove(user, id);
  }
}
