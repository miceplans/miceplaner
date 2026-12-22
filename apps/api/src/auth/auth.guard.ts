import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { findBridgeDevice, findOauthTokenUser, getUserById, withContext } from '@miceplans/db';
import { isRole } from '@miceplans/domain';
import type { Pool } from '@miceplans/db';
import { config } from '../config';
import { DB_POOL } from '../tokens';
import { DEVICE_AUTH_KEY, MCP_AUTH_KEY, mcpChallenge, sha256 } from '../oauth/mcp-token';
import { verifySession } from './jwt';
import { IS_PUBLIC_KEY } from './public.decorator';

/** 모든 요청에서 JWT(MCP 경로는 에이전트 연결 토큰)를 검증하고 DB의 현재 사용자·역할로 컨텍스트를 만든다 (명세 F-01). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DB_POOL) private readonly pool: Pool,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const header: string | undefined = req.headers['authorization'];
    const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
    if (this.reflector.getAllAndOverride<boolean>(MCP_AUTH_KEY, [context.getHandler(), context.getClass()])) {
      req.user = await this.mcpUser(token);
      if (req.user) return true;
      // 에이전트는 이 헤더로 로그인 주소를 찾는다 (RFC 9728).
      context.switchToHttp().getResponse().setHeader('WWW-Authenticate', mcpChallenge(token !== undefined));
      throw new UnauthorizedException('[401] 에이전트 연결이 필요합니다.');
    }
    if (this.reflector.getAllAndOverride<boolean>(DEVICE_AUTH_KEY, [context.getHandler(), context.getClass()])) {
      req.user = await this.deviceUser(token);
      if (req.user) return true;
      throw new UnauthorizedException('[401] 등록되지 않았거나 끊긴 기기입니다.');
    }
    if (!token) throw new UnauthorizedException();

    let payload;
    try {
      payload = await verifySession(token);
    } catch {
      throw new UnauthorizedException('[401] 세션이 유효하지 않습니다.');
    }
    const userId = payload.sub;
    const role = typeof payload.role === 'string' && isRole(payload.role) ? payload.role : undefined;
    if (!userId || !role) throw new UnauthorizedException('[401] 세션이 유효하지 않습니다.');

    // 매 요청 사용자 행을 확인해 삭제되거나 권한이 바뀐 세션을 즉시 무효화한다.
    const user = await withContext(this.pool, { workspaceId: config.workspaceId, userId, role }, (db) => getUserById(db, userId)).catch(
      () => undefined,
    );
    if (!user || user.employmentStatus !== 'active') throw new UnauthorizedException('[401] 사용 중지된 계정입니다.');

    req.user = { workspaceId: config.workspaceId, userId: user.id, role: user.role, name: user.name };
    return true;
  }

  /** 데스크톱 기기 토큰의 주인. 내부 직원이고 재직 중일 때만 받으며, DB 컨텍스트를 그 기기로 묶는다. */
  private async deviceUser(token: string | undefined) {
    if (!token?.startsWith('mice_device_')) return undefined;
    const anonymous = { workspaceId: config.workspaceId, userId: '', role: 'client' as const };
    const device = await withContext(this.pool, anonymous, (db) => findBridgeDevice(db, sha256(token)));
    if (!device) return undefined;
    const user = await withContext(this.pool, { ...anonymous, userId: device.ownerId }, (db) => getUserById(db, device.ownerId));
    if (!user || user.employmentStatus !== 'active' || user.role === 'client') return undefined;
    return { workspaceId: config.workspaceId, userId: user.id, role: user.role, name: user.name, bridgeDeviceId: device.deviceId };
  }

  /** 에이전트 연결 토큰의 주인. 웹 세션 토큰은 받지 않는다. 역할은 토큰이 아니라 DB의 현재 값을 쓴다. */
  private async mcpUser(token: string | undefined) {
    if (!token) return undefined;
    // 신원을 확인하기 전에는 최소 권한(client) 컨텍스트만 쓴다.
    const anonymous = { workspaceId: config.workspaceId, userId: '', role: 'client' as const };
    const userId = await withContext(this.pool, anonymous, (db) => findOauthTokenUser(db, sha256(token), 'access'));
    if (!userId) return undefined;
    const user = await withContext(this.pool, { ...anonymous, userId }, (db) => getUserById(db, userId));
    if (!user || user.employmentStatus !== 'active') return undefined;
    return { workspaceId: config.workspaceId, userId: user.id, role: user.role, name: user.name };
  }
}
