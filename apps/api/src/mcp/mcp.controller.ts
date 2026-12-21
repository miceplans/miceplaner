import { All, BadRequestException, Controller, ForbiddenException, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Auth, type AuthUser } from '../common/auth';
import { config } from '../config';
import { McpAuth } from '../oauth/mcp-token';
import { isSupportedProtocolVersion } from './mcp-protocol';
import { McpService } from './mcp.service';

type McpRequest = IncomingMessage & { body?: unknown };

/**
 * 외부 AI 에이전트용 원격 MCP 엔드포인트 (Streamable HTTP, 상태 없음, JSON 응답).
 * 인증은 OAuth로 발급한 에이전트 연결 토큰(`apps/api/src/oauth`)이며 전역 가드가 검사한다. 웹 세션 토큰은 받지 않는다.
 * 웹 클라이언트가 쓰지 않으므로 OpenAPI 문서에서 뺀다.
 */
@ApiExcludeController()
@McpAuth()
@Controller('mcp')
export class McpController {
  constructor(@Inject(McpService) private readonly mcp: McpService) {}

  @Post()
  async post(@Auth() user: AuthUser, @Req() req: McpRequest, @Res() res: ServerResponse) {
    // 브라우저에서 온 요청(Origin 있음)은 허용 출처만 받는다 (MCP 명세의 DNS 리바인딩 방어). 에이전트 서버는 Origin을 보내지 않는다.
    const origin = req.headers.origin;
    if (origin && !config.webOrigin.split(',').includes(origin)) throw new ForbiddenException('[403] 허용되지 않은 출처입니다.');
    const version = req.headers['mcp-protocol-version'];
    if (typeof version === 'string' && !isSupportedProtocolVersion(version)) throw new BadRequestException(`[400] 지원하지 않는 MCP 프로토콜 버전입니다: ${version}`);

    const response = await this.mcp.handle(user, req.body);
    if (!response) {
      res.writeHead(202).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(response));
  }

  /** 상태 없는 서버라 서버→클라이언트 SSE 스트림(GET)과 세션 종료(DELETE)를 제공하지 않는다. */
  @All()
  notAllowed(@Res() res: ServerResponse) {
    res.writeHead(405, { allow: 'POST', 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ statusCode: 405, message: '[405] POST만 지원합니다.' }));
  }
}
