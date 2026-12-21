import { createHash } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  matchesRedirectUri, mcpConnectionsDto, MCP_SCOPE, oauthRegisterBody, oauthTokenBody,
  type McpConnectionsDto, type OauthAuthorizeParams, type OauthDecisionBody, type OauthDecisionDto, type OauthRequestDto,
} from '@miceplans/contracts';
import {
  createOauthGrant, exchangeOauthCode, findOauthTokenUser, getOauthClient, getUserById, listMcpConnections, refreshOauthToken, registerOauthClient, revokeMcpConnection, withContext, type Pool,
} from '@miceplans/db';
import { HiworksService } from '../auth/hiworks';
import { requireInternal, type AuthUser } from '../common/auth';
import { config } from '../config';
import { DB_POOL } from '../tokens';
import { mcpUrl, newSecret, sha256 } from './mcp-token';

/** 에이전트가 해석하는 OAuth 표준 오류 본문 (RFC 6749 5.2). */
const oauthError = (error: string, description: string) => new BadRequestException({ error, error_description: description });
const hostOf = (uri: string) => new URL(uri).host;
/** 다른 서버용 토큰을 요청하면 거부한다 (RFC 8707). 끝의 `/` 차이는 같은 주소로 본다. */
const isOurResource = (resource: string | undefined) => resource === undefined || resource.replace(/\/$/, '') === mcpUrl();

@Injectable()
export class OauthService {
  constructor(
    @Inject(DB_POOL) private readonly pool: Pool,
    @Inject(HiworksService) private readonly hiworks: HiworksService,
  ) {}

  /** 로그인 전 요청은 최소 권한(client) 익명 컨텍스트로 고정 입력 DB 함수만 실행한다. */
  private readonly anonymous = (userId = '') => ({ workspaceId: config.workspaceId, userId, role: 'client' as const });

  async register(raw: unknown) {
    const body = oauthRegisterBody.safeParse(raw);
    if (!body.success) {
      const badUri = body.error.issues.some((i) => i.path[0] === 'redirect_uris');
      throw badUri ? oauthError('invalid_redirect_uri', 'redirect_uris must be https or loopback http URLs') : oauthError('invalid_client_metadata', 'invalid client metadata');
    }
    const { redirect_uris } = body.data;
    const client_name = body.data.client_name || hostOf(redirect_uris[0]!);
    const client_id = await withContext(this.pool, this.anonymous(), (db) => registerOauthClient(db, client_name, redirect_uris));
    return {
      client_id, client_name, redirect_uris, client_id_issued_at: Math.floor(Date.now() / 1000), scope: MCP_SCOPE,
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
    };
  }

  /** 등록된 주소로만 돌려보낸다. 어긋나면 리디렉션하지 않고 화면에 오류를 보여 준다. */
  private async client(user: AuthUser, params: OauthAuthorizeParams) {
    requireInternal(user);
    const client = await withContext(this.pool, user, (db) => getOauthClient(db, params.client_id));
    if (!client) throw new NotFoundException('[404] 등록되지 않은 에이전트입니다. 에이전트에서 다시 연결해 주세요.');
    if (!client.redirectUris.some((uri) => matchesRedirectUri(uri, params.redirect_uri))) throw new BadRequestException('[400] 에이전트가 등록한 주소와 돌아갈 주소가 다릅니다.');
    if (!isOurResource(params.resource)) throw new BadRequestException(`[400] 연결 주소가 다릅니다. ${mcpUrl()} 로 다시 연결해 주세요.`);
    return client;
  }

  async describe(user: AuthUser, params: OauthAuthorizeParams): Promise<OauthRequestDto> {
    const client = await this.client(user, params);
    return { clientName: client.name, redirectHost: hostOf(params.redirect_uri) };
  }

  async decide(user: AuthUser, body: OauthDecisionBody): Promise<OauthDecisionDto> {
    const client = await this.client(user, body);
    const redirect = new URL(body.redirect_uri);
    if (body.approve) {
      const code = newSecret('code');
      await withContext(this.pool, user, (db) =>
        createOauthGrant(db, { userId: user.userId, clientId: client.id, clientName: client.name, redirectUri: body.redirect_uri, codeHash: sha256(code), codeChallenge: body.code_challenge }));
      redirect.searchParams.set('code', code);
    } else {
      redirect.searchParams.set('error', 'access_denied');
    }
    if (body.state !== undefined) redirect.searchParams.set('state', body.state);
    redirect.searchParams.set('iss', config.mcpPublicOrigin);
    return { redirectUrl: redirect.href };
  }

  async token(raw: unknown) {
    const parsed = oauthTokenBody.safeParse(raw);
    if (!parsed.success) {
      const grantType = (raw as { grant_type?: unknown } | undefined)?.grant_type;
      throw typeof grantType === 'string' && !['authorization_code', 'refresh_token'].includes(grantType)
        ? oauthError('unsupported_grant_type', 'use authorization_code or refresh_token')
        : oauthError('invalid_request', 'missing or malformed parameter');
    }
    const body = parsed.data;
    if (!isOurResource(body.resource)) throw oauthError('invalid_target', `resource must be ${mcpUrl()}`);
    const access = newSecret('access');
    const refresh = newSecret('refresh');
    const issued = { clientId: body.client_id, accessHash: sha256(access), refreshHash: sha256(refresh) };

    let ttl: number | null;
    if (body.grant_type === 'authorization_code') {
      const challenge = createHash('sha256').update(body.code_verifier).digest('base64url');
      ttl = await withContext(this.pool, this.anonymous(), (db) => exchangeOauthCode(db, { ...issued, codeHash: sha256(body.code), redirectUri: body.redirect_uri, challenge }));
    } else {
      const hash = sha256(body.refresh_token);
      await this.requireMember(hash);
      ttl = await withContext(this.pool, this.anonymous(), (db) => refreshOauthToken(db, { ...issued, hash }));
    }
    if (ttl === null) throw oauthError('invalid_grant', 'code or refresh token is invalid, expired, or revoked');
    return { access_token: access, token_type: 'Bearer', expires_in: ttl, refresh_token: refresh, scope: MCP_SCOPE };
  }

  /** 웹의 세션 연장과 같이, 갱신할 때마다 재직 상태와 하이웍스 구성원인지 다시 확인한다. 조회 장애(503)면 토큰을 쓰지 않은 채 실패한다. */
  private async requireMember(refreshHash: string) {
    const userId = await withContext(this.pool, this.anonymous(), (db) => findOauthTokenUser(db, refreshHash, 'refresh'));
    const user = userId ? await withContext(this.pool, this.anonymous(userId), (db) => getUserById(db, userId)) : undefined;
    if (!user || user.role === 'client' || user.employmentStatus !== 'active' || !(await this.hiworks.findMember(user.email))) {
      throw oauthError('invalid_grant', 'the user no longer has access');
    }
  }

  async list(user: AuthUser): Promise<McpConnectionsDto> {
    requireInternal(user);
    const rows = await withContext(this.pool, user, listMcpConnections);
    return mcpConnectionsDto.parse({
      mcpUrl: mcpUrl(),
      connections: rows.map(({ redirectUri, ...row }) => ({
        ...row, redirectHost: hostOf(redirectUri), connectedAt: row.connectedAt.toISOString(), lastUsedAt: row.lastUsedAt?.toISOString() ?? null, expiresAt: row.expiresAt.toISOString(),
      })),
    });
  }

  async revoke(user: AuthUser, id: string): Promise<{ ok: true }> {
    requireInternal(user);
    if (!(await withContext(this.pool, user, (db) => revokeMcpConnection(db, user.userId, id)))) throw new NotFoundException('[404] 연결을 찾을 수 없습니다.');
    return { ok: true };
  }
}
