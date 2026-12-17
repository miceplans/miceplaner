import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { companyLinkDto, type SaveCompanyLinkBody } from '@miceplans/contracts';
import { createCompanyLink, deleteCompanyLink, listCompanyLinks, updateCompanyLink, withContext } from '@miceplans/db';
import { canManageCompanyLinks } from '@miceplans/domain';
import type { Pool, PoolClient } from '@miceplans/db';
import { AuthUser, requireInternal } from '../common/auth';
import { assertFound, assertOk, mapDbError } from '../common/http';
import { DB_POOL } from '../tokens';

/** 회사 바로가기 (명세 F-15). 내부 직원이 보고 Super Admin만 고친다. 권한은 여기와 RLS에서 모두 확인한다. */
@Injectable()
export class CompanyLinksService {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  private run<T>(user: AuthUser, fn: (db: PoolClient) => Promise<T>): Promise<T> {
    return withContext(this.pool, user, fn).catch((error) => mapDbError(error));
  }

  private requireManager(user: AuthUser) {
    if (!canManageCompanyLinks(user.role)) throw new ForbiddenException('[403] 바로가기는 최고 관리자만 고칠 수 있습니다.');
  }

  async list(user: AuthUser) {
    requireInternal(user);
    return (await this.run(user, (db) => listCompanyLinks(db))).map((r) => companyLinkDto.parse(r));
  }

  async create(user: AuthUser, body: SaveCompanyLinkBody) {
    this.requireManager(user);
    return companyLinkDto.parse(await this.run(user, (db) => createCompanyLink(db, user.userId, body)));
  }

  async update(user: AuthUser, id: string, body: SaveCompanyLinkBody) {
    this.requireManager(user);
    return companyLinkDto.parse(assertFound(await this.run(user, (db) => updateCompanyLink(db, user.userId, id, body)), '바로가기'));
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    this.requireManager(user);
    assertOk(await this.run(user, (db) => deleteCompanyLink(db, id)), '바로가기');
  }
}
