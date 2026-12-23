import { describe, expect, it } from 'vitest';
import { AGENT_TOOL_NAMES } from '@miceplans/contracts';
import { APP_TOOLS, toRequest } from '../src/mcp/app-tools';

const tool = (name: string) => APP_TOOLS.tools.find((t) => t.name === name);

describe('앱 API 도구 (외부 에이전트, 바로 반영)', () => {
  it('업무 API는 도구가 되고, 계정·연결·파일 원본·Client 포털 API는 빠진다', () => {
    for (const name of ['eventsList', 'eventsCreate', 'itemsUpdate', 'itemsReschedule', 'leaveRequest', 'generalTasksCreate', 'noticesCreate', 'partnersSave', 'approveProposal']) expect(tool(name), name).toBeDefined();
    for (const name of ['login', 'register', 'refreshSession', 'authChangePassword', 'decideOauthRequest', 'mcpConnectionsRemove', 'aiChat', 'uploadEventFile', 'downloadFile', 'portalEvents']) expect(tool(name), name).toBeUndefined();
    // 웹 AI 도구와 이름이 겹치지 않는다.
    for (const name of AGENT_TOOL_NAMES) expect(tool(name)).toBeUndefined();
  });

  it('경로 값·query·body를 나눈 객체 스키마이고, 참조를 펼쳐 둔다', () => {
    const update = tool('itemsUpdate')!;
    expect(update.inputSchema).toMatchObject({ type: 'object', required: ['id', 'body'] });
    expect(JSON.stringify(update.inputSchema)).not.toContain('$ref');
    expect(update.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tool('itemsRemove')!.annotations).toMatchObject({ destructiveHint: true });
    expect(tool('eventsList')!.annotations.readOnlyHint).toBe(true);
  });

  it('초과·미만 경계는 불리언이 아니라 숫자로 준다 (불리언이면 Claude가 도구를 뺀다)', () => {
    expect(JSON.stringify(APP_TOOLS.tools)).not.toMatch(/"exclusive(Minimum|Maximum)":(true|false)/);
    for (const [name, field] of [['itemsAssign', 'expectedVersion'], ['itemsReschedule', 'expectedVersion'], ['itemsSetClientVisible', 'expectedVersion'], ['generalTasksUpdate', 'expectedVersion'], ['docsSetVisibility', 'expectedVersion'], ['eventsSetPublicVisibility', 'version']] as const) {
      const { body } = tool(name)!.inputSchema.properties as { body: { properties: Record<string, Record<string, unknown>> } };
      expect(body.properties[field], name).toMatchObject({ type: 'integer', exclusiveMinimum: 0 });
      expect(body.properties[field], name).not.toHaveProperty('minimum');
    }
    const { body } = tool('notificationsMarkRead')!.inputSchema.properties as { body: { properties: { ids: { items: unknown } } } };
    expect(body.properties.ids.items).toMatchObject({ exclusiveMinimum: 0 });
  });

  it('인자를 요청으로 바꾸고, 경로 값은 인코딩하며, 모르는 query는 거부한다', () => {
    const get = APP_TOOLS.operations.get('itemsGet')!;
    expect(toRequest(get, { id: '../auth/me' })).toEqual({ url: '/items/..%2Fauth%2Fme' });
    expect(toRequest(get, {})).toBe('id가 필요합니다.');
    const search = APP_TOOLS.operations.get('knowledgeSearch')!;
    expect(toRequest(search, { query: { q: '호텔 A' } })).toEqual({ url: '/search?q=%ED%98%B8%ED%85%94+A' });
    expect(toRequest(search, { query: { x: 1 } })).toBe('알 수 없는 query 값입니다: x');
    expect(toRequest(APP_TOOLS.operations.get('generalTasksCreate')!, { body: { title: 'a' } })).toEqual({ url: '/general-tasks', body: { title: 'a' } });
  });
});
