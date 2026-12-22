import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MCP_SCOPE, oauthAuthorizeParams, oauthDecisionBody, type OauthAuthorizeParams, type OauthDecisionBody } from '@miceplans/contracts';
import { Public } from '../auth/public.decorator';
import { Auth, type AuthUser } from '../common/auth';
import { Returns } from '../common/openapi';
import { RateLimit, RateLimitGuard } from '../common/rate-limit';
import { ZodBody, ZodQuery } from '../common/zod';
import { config } from '../config';
import { mcpUrl } from './mcp-token';
import { OauthService } from './oauth.service';

/**
 * 에이전트가 MCP 주소만 받아 로그인 주소를 찾고 토큰을 받는 OAuth 서버 (MCP 인증 명세 2025-11-25).
 * 표준 경로는 웹 주소로 공개하고 apps/web/vercel.json의 rewrites가 이 API로 넘긴다. 허용 화면만 웹(/oauth/authorize)에 있다.
 * 에이전트가 쓰는 표준 엔드포인트는 웹 클라이언트가 부르지 않으므로 OpenAPI에서 뺀다.
 */
@ApiTags('oauth')
@Controller()
@UseGuards(RateLimitGuard)
export class OauthController {
  constructor(@Inject(OauthService) private readonly oauth: OauthService) {}

  @Public()
  @ApiExcludeEndpoint()
  @Get(['.well-known/oauth-protected-resource', '.well-known/oauth-protected-resource/mcp'])
  resourceMetadata() {
    return { resource: mcpUrl(), authorization_servers: [config.mcpPublicOrigin], scopes_supported: [MCP_SCOPE], bearer_methods_supported: ['header'], resource_name: 'MICEPLANNER' };
  }

  @Public()
  @ApiExcludeEndpoint()
  @Get('.well-known/oauth-authorization-server')
  serverMetadata() {
    const origin = config.mcpPublicOrigin;
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      scopes_supported: [MCP_SCOPE],
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
    };
  }

  @Public()
  @ApiExcludeEndpoint()
  @Post('oauth/register')
  @RateLimit({ scope: 'oauth-register', get ipPerWindow() { return config.oauthRegisterIpLimit; }, windowSeconds: 3600 })
  @Header('Cache-Control', 'no-store')
  register(@Body() body: unknown) {
    return this.oauth.register(body);
  }

  @Public()
  @ApiExcludeEndpoint()
  @Post('oauth/token')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  token(@Body() body: unknown) {
    return this.oauth.token(body);
  }

  @Get('oauth/request')
  @ApiOperation({ summary: '에이전트 연결 요청 확인 (허용 화면)', operationId: 'getOauthRequest' })
  @Returns('OauthRequestDto')
  request(@Auth() user: AuthUser, @ZodQuery(oauthAuthorizeParams) query: OauthAuthorizeParams) {
    return this.oauth.describe(user, query);
  }

  @Post('oauth/decision')
  @HttpCode(200)
  @ApiOperation({ summary: '에이전트 연결 허용 또는 거절', operationId: 'decideOauthRequest' })
  @Returns('OauthDecisionDto')
  decide(@Auth() user: AuthUser, @ZodBody(oauthDecisionBody) body: OauthDecisionBody) {
    return this.oauth.decide(user, body);
  }
}

/** 본인이 허용한 에이전트 연결 목록과 끊기. */
@ApiTags('oauth')
@Controller('mcp-connections')
export class McpConnectionsController {
  constructor(@Inject(OauthService) private readonly oauth: OauthService) {}

  @Get()
  @ApiOperation({ summary: '내 AI 에이전트 연결 목록과 연결 주소' })
  @Returns('McpConnectionsDto')
  list(@Auth() user: AuthUser) {
    return this.oauth.list(user);
  }

  @Delete(':id')
  @ApiOperation({ summary: '내 AI 에이전트 연결 끊기 (즉시 적용, 감사 로그)' })
  remove(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.oauth.revoke(user, id);
  }
}
