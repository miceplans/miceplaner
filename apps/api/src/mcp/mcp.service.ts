import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { AGENT_TOOLS, type AgentToolName } from '@miceplans/contracts';
import { canQueryAi } from '@miceplans/domain';
import { ToolError, type PersonNameMasker } from '@miceplans/ai';
import { hitRateLimit, logAiCall, withContext, type Pool } from '@miceplans/db';
import { AiService } from '../ai/ai.service';
import type { AuthUser } from '../common/auth';
import { rateLimitKey } from '../common/rate-limit';
import { config } from '../config';
import { DB_POOL } from '../tokens';
import { handleMcpMessage, toolSuccess, toolText, type JsonRpcResponse, type McpToolResult } from './mcp-protocol';

/** 호출 로그(ai_calls.model)에서 MCP 호출을 웹 질의와 구분하는 값. 모델은 외부 에이전트 쪽에 있어 알 수 없다. */
export const MCP_LOG_MODEL = 'mcp';
const MCP_RATE_WINDOW_SECONDS = 60;
const LOG_ARGUMENT_CHARS = 4_000;

/**
 * 외부 AI 에이전트(Meta Muse 등)에 MICEPLANNER 에이전트 도구를 MCP로 제공한다 (명세 F-11).
 * 웹 질의와 같은 도구 구현·RLS 컨텍스트·이름 토큰화·예산 차단을 그대로 쓰며, 쓰기는 승인 대기 제안까지만 한다.
 */
@Injectable()
export class McpService {
  constructor(
    @Inject(DB_POOL) private readonly pool: Pool,
    @Inject(AiService) private readonly ai: AiService,
  ) {}

  async handle(user: AuthUser, message: unknown): Promise<JsonRpcResponse | null> {
    if (!canQueryAi(user.role)) throw new ForbiddenException('[403] Client는 AI 도구에 접근할 수 없습니다.');
    let masker: PersonNameMasker | undefined;
    return handleMcpMessage(message, async (name, args) => {
      masker ??= await this.ai.createMasker(user);
      return this.callTool(user, masker, name, args);
    });
  }

  private async callTool(user: AuthUser, masker: PersonNameMasker, name: AgentToolName, args: Record<string, unknown>): Promise<McpToolResult> {
    const started = Date.now();
    const input = AGENT_TOOLS[name].input.safeParse(args);
    if (!input.success) return toolText(`[400] 입력이 올바르지 않습니다: ${input.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`);

    // 사용자당 분당 도구 호출 한도. LLM 비용은 없지만 검색·DB 부하를 묶는다. 카운터는 서버리스 인스턴스 사이에서 공유한다.
    const allowed = await withContext(this.pool, user, (db) => hitRateLimit(db, rateLimitKey('mcp', 'user', user.userId), MCP_RATE_WINDOW_SECONDS, config.mcpRequestsPerMinute));
    if (!allowed) return toolText('[429] 도구 호출이 너무 잦습니다. 잠시 후 다시 시도해 주세요.');

    const handlers = this.ai.toolHandlers(user, masker);
    const handler = handlers[name] as (value: unknown) => Promise<unknown>;
    let result: McpToolResult;
    let error: string | null = null;
    try {
      result = toolSuccess(await handler(input.data));
    } catch (e) {
      if (e instanceof ToolError) {
        error = e.message;
        result = toolText(masker.redactText(e.message));
      } else {
        error = e instanceof Error ? e.message : String(e);
        console.error(`[mcp] 도구 실행 실패 (${name}): ${error}`);
        result = toolText('[500] 도구를 실행하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }
    }
    await this.log(user, name, args, !result.isError, started, error);
    return result;
  }

  /** 웹 질의와 같은 ai_calls에 남긴다(본인과 Super Admin만 조회). 인자는 외부 모델이 보낸 값이라 이미 이름이 토큰화돼 있다. */
  private async log(user: AuthUser, name: string, args: Record<string, unknown>, ok: boolean, started: number, error: string | null) {
    const serialized = JSON.stringify(args);
    const eventId = typeof args.eventId === 'string' && /^[0-9a-f-]{36}$/i.test(args.eventId) ? args.eventId : null;
    try {
      await withContext(this.pool, user, (db) =>
        logAiCall(db, {
          userId: user.userId, eventId, model: MCP_LOG_MODEL, messages: [],
          toolCalls: [{ name, arguments: serialized.length > LOG_ARGUMENT_CHARS ? `${serialized.slice(0, LOG_ARGUMENT_CHARS)}…` : serialized, ok }],
          promptTokens: null, completionTokens: null, latencyMs: Date.now() - started, error,
        }),
      );
    } catch {
      // 로그 실패가 도구 응답을 막지 않는다.
    }
  }
}
