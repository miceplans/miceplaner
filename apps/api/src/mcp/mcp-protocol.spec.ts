import { describe, expect, it, vi } from 'vitest';
import { AGENT_TOOL_NAMES } from '@miceplans/contracts';
import { handleMcpMessage, mcpTools, negotiateProtocolVersion, toolSuccess, type ToolServer } from './mcp-protocol';

const server = (call = vi.fn(async () => toolSuccess({})) as ToolServer['call']): ToolServer => ({ tools: mcpTools, call });
const noTool = server();

describe('MCP 프로토콜 (상태 없음, JSON 응답)', () => {
  it('initialize는 요청 버전을 지원하면 그대로, 모르면 최신으로 답하고 도구 기능만 알린다', async () => {
    const res = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'muse', version: '1' } } }, noTool);
    expect(res).toMatchObject({ id: 1, result: { protocolVersion: '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'miceplanner' } } });
    expect(negotiateProtocolVersion('1999-01-01')).toBe('2025-11-25');
  });

  it('알림과 클라이언트 응답에는 답하지 않는다', async () => {
    expect(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, noTool)).toBeNull();
    expect(await handleMcpMessage({ jsonrpc: '2.0', id: 9, result: {} }, noTool)).toBeNull();
  });

  it('tools/list는 에이전트 도구 계약 전체를 객체 스키마와 힌트로 내보낸다', async () => {
    const res = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, noTool);
    const tools = (res as { result: { tools: typeof mcpTools } }).result.tools;
    expect(tools.map((t) => t.name)).toEqual(AGENT_TOOL_NAMES);
    for (const t of tools) expect(t.inputSchema.type).toBe('object');
    expect(tools.find((t) => t.name === 'query_events')!.annotations.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === 'propose_wiki_edit')!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    // 기본값이 있는 입력(limit)은 필수가 아니다.
    expect(tools.find((t) => t.name === 'search_wiki')!.inputSchema.required).toEqual(['query']);
  });

  it('tools/call은 아는 도구만 실행하고, 모르는 도구·메서드·형식은 JSON-RPC 오류다', async () => {
    const call = vi.fn(async () => toolSuccess({ events: [] }));
    const srv = server(call);
    const res = await handleMcpMessage({ jsonrpc: '2.0', id: 'a', method: 'tools/call', params: { name: 'query_events', arguments: { year: 2026 } } }, srv);
    expect(call).toHaveBeenCalledWith('query_events', { year: 2026 });
    expect(res).toMatchObject({ id: 'a', result: { isError: false, structuredContent: { events: [] } } });

    expect(await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'delete_event', arguments: {} } }, srv)).toMatchObject({ error: { code: -32602 } });
    expect(await handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, srv)).toMatchObject({ error: { code: -32601 } });
    expect(await handleMcpMessage([{ jsonrpc: '2.0', id: 5, method: 'ping' }], srv)).toMatchObject({ id: null, error: { code: -32600 } });
    expect(await handleMcpMessage({ id: 6, method: 'ping' }, srv)).toMatchObject({ error: { code: -32600 } });
    expect(await handleMcpMessage({ jsonrpc: '2.0', id: 7, method: 'ping' }, srv)).toEqual({ jsonrpc: '2.0', id: 7, result: {} });
  });
});
