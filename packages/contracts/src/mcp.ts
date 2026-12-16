import { z } from 'zod';

/**
 * 원격 MCP 서버(`POST /mcp`)의 JSON-RPC 봉투 계약 (명세 F-11 외부 에이전트 연결).
 * 상태 없는 Streamable HTTP로 도구만 제공한다. 도구 입출력은 agent-tools.ts의 AGENT_TOOLS를 그대로 쓴다.
 */

/** 지원하는 MCP 프로토콜 버전. 앞이 최신이며, 클라이언트가 모르는 버전을 요청하면 최신으로 답한다. */
export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;

const jsonRpcId = z.union([z.string(), z.number().int()]);

/** id가 있으면 요청, 없으면 알림이다. 일괄 요청(배열)은 2025-06-18부터 빠져 받지 않는다. */
export const mcpMessage = z.object({
  jsonrpc: z.literal('2.0'),
  id: jsonRpcId.optional(),
  method: z.string().min(1),
  params: z.record(z.string(), z.unknown()).optional(),
});
export type McpMessage = z.infer<typeof mcpMessage>;

export const mcpToolCallParams = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).default({}),
});

/** JSON-RPC 2.0 표준 오류 코드. */
export const JSON_RPC_ERRORS = { parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603 } as const;
