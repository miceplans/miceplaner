import { z } from 'zod';
import { AGENT_TOOLS, JSON_RPC_ERRORS, MCP_PROTOCOL_VERSIONS, mcpMessage, mcpToolCallParams } from '@miceplans/contracts';
import type { McpToolDef } from './app-tools';

/**
 * 상태 없는 MCP(Streamable HTTP, JSON 응답) 프로토콜 처리. 세션·SSE 스트림을 두지 않아 서버리스 함수 한 번의 요청으로 끝난다.
 * 도구만 제공하며(resources·prompts 없음), 도구 목록과 실행은 호출자가 넘긴다.
 */

export const MCP_SERVER_INFO = { name: 'miceplanner', title: 'MICEPLANNER', version: '0.1.0' } as const;

export const MCP_INSTRUCTIONS = [
  'MICEPLANNER의 행사·일정·할 일·위키·휴가·공지·협력사 등을 연결한 사용자의 권한으로 조회하고 바꾼다.',
  '이름이 소문자 동사로 시작하지 않는 도구(eventsList, itemsUpdate 등)는 앱 API 그대로이며, 읽기가 아닌 도구는 사용자 권한으로 바로 반영된다. 되돌리기 어려운 변경(삭제, 권한·공개 상태 변경)은 실행 전에 사용자에게 확인하라.',
  '앱 API 도구의 경로 값은 최상위 인자로, 쿼리는 query, 본문은 body로 넘긴다. 담당자·마감일·공개 상태 변경은 조회한 version을 함께 보내야 하며, 409면 다시 조회해 최신 값으로 재시도한다.',
  'query_events·search_wiki 등 소문자 도구는 사람 이름을 <PERSON_001> 같은 토큰으로, 예산을 [REDACTED_BUDGET]으로 가리고, propose_* 도구는 PM·AM 승인 대기 제안만 저장한다. 앱 API 도구는 가리지 않은 실제 값을 준다.',
].join('\n');

export type McpToolResult = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError: boolean };

export type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: unknown }
  | { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } };

export const toolText = (text: string, isError = true): McpToolResult => ({ content: [{ type: 'text', text }], isError });

export const toolSuccess = (value: unknown): McpToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
  ...(value && typeof value === 'object' && !Array.isArray(value) ? { structuredContent: value as Record<string, unknown> } : {}),
  isError: false,
});

/** 클라이언트가 요청한 버전을 지원하면 그대로, 아니면 최신 버전으로 답한다 (MCP 버전 협상). */
export const negotiateProtocolVersion = (requested: unknown): string =>
  typeof requested === 'string' && (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested) ? requested : MCP_PROTOCOL_VERSIONS[0];

export const isSupportedProtocolVersion = (version: string) => (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(version);

/** 웹 AI와 함께 쓰는 도구. 읽기 도구는 readOnly, 제안 도구는 데이터를 바꾸지 않지만 제안 행을 하나 더 만드므로 멱등이 아니다. */
export const mcpTools: McpToolDef[] = Object.entries(AGENT_TOOLS).map(([name, tool]) => ({
  name,
  description: tool.kind === 'propose' ? `${tool.description} (제안만 저장하며 PM·AM 승인 전에는 반영되지 않는다.)` : tool.description,
  inputSchema: z.toJSONSchema(tool.input, { io: 'input' }) as Record<string, unknown>,
  annotations: tool.kind === 'read'
    ? { readOnlyHint: true, openWorldHint: false }
    : { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
}));

const ok = (id: string | number, result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result });
const fail = (id: string | number | null, code: number, message: string): JsonRpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } });

/** 이 요청에서 쓸 수 있는 도구와 실행 함수. 목록에 없는 이름은 실행하지 않는다. */
export type ToolServer = { tools: McpToolDef[]; call: (name: string, args: Record<string, unknown>) => Promise<McpToolResult> };

/**
 * JSON-RPC 메시지 하나를 처리한다. 알림(id 없음)과 클라이언트의 응답 메시지에는 null을 돌려주며, HTTP는 202로 답한다.
 * 형식이 틀린 메시지는 JSON-RPC 오류로 답한다.
 */
export async function handleMcpMessage(raw: unknown, server: ToolServer): Promise<JsonRpcResponse | null> {
  if (Array.isArray(raw)) return fail(null, JSON_RPC_ERRORS.invalidRequest, '일괄 요청은 지원하지 않습니다.');
  const parsed = mcpMessage.safeParse(raw);
  if (!parsed.success) {
    // 클라이언트가 보낸 응답(result·error)은 받기만 한다. 이 서버는 클라이언트에 요청을 보내지 않는다.
    if (raw && typeof raw === 'object' && 'jsonrpc' in raw && ('result' in raw || 'error' in raw)) return null;
    return fail(null, JSON_RPC_ERRORS.invalidRequest, 'JSON-RPC 2.0 요청 형식이 아닙니다.');
  }
  const { id, method, params } = parsed.data;
  if (id === undefined) return null;

  switch (method) {
    case 'initialize':
      return ok(id, {
        protocolVersion: negotiateProtocolVersion(params?.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: MCP_SERVER_INFO,
        instructions: MCP_INSTRUCTIONS,
      });
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, { tools: server.tools });
    case 'tools/call': {
      const call = mcpToolCallParams.safeParse(params ?? {});
      if (!call.success) return fail(id, JSON_RPC_ERRORS.invalidParams, 'name과 arguments가 필요합니다.');
      if (!server.tools.some((t) => t.name === call.data.name)) return fail(id, JSON_RPC_ERRORS.invalidParams, `알 수 없는 도구입니다: ${call.data.name}`);
      return ok(id, await server.call(call.data.name, call.data.arguments));
    }
    default:
      return fail(id, JSON_RPC_ERRORS.methodNotFound, `지원하지 않는 메서드입니다: ${method}`);
  }
}
