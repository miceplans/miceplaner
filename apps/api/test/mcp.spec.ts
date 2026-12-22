import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { SignJWT } from 'jose';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { connectTestAdmin, type TestAdmin } from '@miceplans/db/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = { pm: id(3011), member: id(3012), client: id(3014), admin: id(3015), other: id(3016) };
const NAMES = { pm: '김기획', member: '이멤버', client: '고객', admin: '관리자', other: '박타행사' } as const;
const EVENT = id(3101);
const OTHER_EVENT = id(3102);
const CO = id(3201);
const PROGRAM = id(3301);

let app: INestApplication;
let admin: TestAdmin;
const tokens: Record<string, string> = {};
const AGENT = id(3401);
const agentToken = (user: string) => `mice_access_test-${user}`;
const agent = (user: keyof typeof U) => ({ Authorization: `Bearer ${agentToken(user)}` });
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const secret = () => new TextEncoder().encode(process.env.JWT_SECRET);
const sign = (sub: string, role: string) => new SignJWT({ role }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).sign(secret());
const as = (user: keyof typeof U) => ({ Authorization: `Bearer ${tokens[user]}` });
const api = () => request(app.getHttpServer());

let rpcId = 0;
const rpc = (user: keyof typeof U, method: string, params?: unknown) =>
  api().post('/mcp').set(agent(user)).set('accept', 'application/json, text/event-stream').send({ jsonrpc: '2.0', id: ++rpcId, method, params });
const callTool = async (user: keyof typeof U, name: string, args: unknown) => {
  const res = await rpc(user, 'tools/call', { name, arguments: args }).expect(200);
  const result = res.body.result as { isError: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> };
  return { ...result, text: result.content[0]!.text };
};

beforeAll(async () => {
  admin = await connectTestAdmin(process.env.TEST_PG_ADMIN_URL!);
  await admin.query(`INSERT INTO oauth_clients (id, name, redirect_uris) VALUES ($1, 'Muse', '{https://muse.example/cb}')`, [AGENT]);
  for (const [key, uid] of Object.entries(U)) {
    const role = key === 'admin' ? 'super_admin' : key === 'client' ? 'client' : 'staff';
    await admin.query(`INSERT INTO users (id, name, email, role) VALUES ($1, $2, 'mcp-' || $3 || '@x.test', $4)`, [uid, NAMES[key as keyof typeof NAMES], key, role]);
    tokens[key] = await sign(uid, role);
    // 연결 절차는 oauth.spec.ts가 검증한다. 여기서는 이미 연결된 상태를 만든다.
    await admin.query(
      `WITH g AS (INSERT INTO oauth_grants (user_id, client_id, redirect_uri, code_hash, code_challenge, connected_at) VALUES ($1, $2, 'https://muse.example/cb', $3, 'x', now()) RETURNING id)
       INSERT INTO oauth_tokens (hash, grant_id, kind, expires_at) SELECT $4, id, 'access', now() + interval '1 hour' FROM g`,
      [uid, AGENT, hash(`code-${key}`), hash(agentToken(key))],
    );
  }
  await admin.query(`INSERT INTO clients (id, name) VALUES ($1, 'MCP 고객사')`, [CO]);
  for (const e of [EVENT, OTHER_EVENT]) await admin.query(`INSERT INTO events (id, client_id, name, start_date, end_date) VALUES ($1, $2, $3, '2026-05-01', '2026-05-03')`, [e, CO, `mcp-event-${e.slice(-3)}`]);
  await admin.query(`INSERT INTO event_members VALUES ($1,$2,'pm'), ($1,$3,'member'), ($4,$5,'pm')`, [EVENT, U.pm, U.member, OTHER_EVENT, U.other]);
  await admin.query(`INSERT INTO event_items (id, event_id, kind, title, created_by) VALUES ($1, $2, 'program', '개막식', $3)`, [PROGRAM, EVENT, U.pm]);

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});

afterAll(async () => {
  await app.close();
  const events = [EVENT, OTHER_EVENT];
  const users = Object.values(U);
  await admin.query(`DELETE FROM ai_calls WHERE user_id = ANY($1)`, [users]);
  await admin.query(`DELETE FROM general_tasks WHERE created_by = ANY($1)`, [users]);
  await admin.query(`DELETE FROM bridge_jobs WHERE owner_id = ANY($1)`, [users]);
  await admin.query(`DELETE FROM bridge_devices WHERE owner_id = ANY($1)`, [users]);
  await admin.query(`DELETE FROM ai_proposals WHERE event_id = ANY($1)`, [events]);
  await admin.query(`DELETE FROM audit_log WHERE event_id = ANY($1) OR actor_id = ANY($2)`, [events, users]);
  await admin.query(`DELETE FROM wiki_revisions WHERE event_id = ANY($1)`, [events]);
  await admin.query(`DELETE FROM knowledge_chunks WHERE event_id = ANY($1)`, [events]);
  await admin.query(`DELETE FROM event_docs WHERE event_id = ANY($1)`, [events]);
  await admin.query(`DELETE FROM event_items WHERE event_id = ANY($1)`, [events]);
  await admin.query(`ALTER TABLE event_members DISABLE TRIGGER USER`);
  await admin.query(`DELETE FROM event_members WHERE event_id = ANY($1)`, [events]);
  await admin.query(`ALTER TABLE event_members ENABLE TRIGGER USER`);
  await admin.query(`DELETE FROM events WHERE id = ANY($1)`, [events]);
  await admin.query(`DELETE FROM clients WHERE id = $1`, [CO]);
  await admin.query(`DELETE FROM oauth_grants WHERE user_id = ANY($1)`, [users]);
  await admin.query(`DELETE FROM oauth_clients WHERE id = $1`, [AGENT]);
  await admin.query(`DELETE FROM users WHERE id = ANY($1)`, [users]);
  await admin.end();
});

describe('외부 에이전트용 MCP (POST /mcp)', () => {
  it('연결 토큰이 없거나 웹 세션 토큰이면 401, Client는 403이다', async () => {
    const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} };
    await api().post('/mcp').send(init).expect(401);
    await api().post('/mcp').set(as('member')).send(init).expect(401);
    await rpc('client', 'initialize', {}).expect(403);
  });

  it('initialize·tools/list에 답하고, 알림은 202, GET·DELETE는 405다', async () => {
    const init = await rpc('member', 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'muse', version: '1' } }).expect(200);
    expect(init.body.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'miceplanner' } });
    await api().post('/mcp').set(agent('member')).send({ jsonrpc: '2.0', method: 'notifications/initialized' }).expect(202);
    const list = await rpc('member', 'tools/list').expect(200);
    expect(list.body.result.tools.map((t: { name: string }) => t.name)).toContain('query_tasks');
    await api().get('/mcp').set(agent('member')).expect(405);
    await api().delete('/mcp').set(agent('member')).expect(405);
  });

  it('지원하지 않는 프로토콜 버전 헤더와 허용되지 않은 Origin은 거부한다', async () => {
    await rpc('member', 'ping').set('mcp-protocol-version', '1999-01-01').expect(400);
    await rpc('member', 'ping').set('origin', 'https://evil.example').expect(403);
    await rpc('member', 'ping').set('mcp-protocol-version', '2025-11-25').expect(200);
  });

  it('도구는 호출한 사용자의 RLS 범위에서 실행된다', async () => {
    const tasks = await callTool('member', 'query_tasks', { eventId: EVENT });
    expect(tasks.isError).toBe(false);
    expect((tasks.structuredContent as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([PROGRAM]);

    const otherDoc = (await api().post(`/events/${OTHER_EVENT}/docs`).set(as('other')).send({ title: '타 행사 문서', bodyMd: '비공개', visibility: 'members' }).expect(201)).body as { id: string };
    const denied = await callTool('member', 'read_wiki_page', { docId: otherDoc.id });
    expect(denied).toMatchObject({ isError: true, text: expect.stringContaining('[404]') });
  });

  it('사람 이름은 토큰으로, 예산은 [REDACTED_BUDGET]으로 가려 외부 모델에 넘긴다', async () => {
    const memo = (await api().post(`/events/${EVENT}/docs`).set(as('pm')).send({ title: '운영 메모', bodyMd: `담당: ${NAMES.pm}\n\n현장 집결 09:00`, visibility: 'members' }).expect(201)).body as { id: string };
    const page = await callTool('member', 'read_wiki_page', { docId: memo.id });
    expect(page.isError).toBe(false);
    expect(page.text).not.toContain(NAMES.pm);
    expect(page.text).toMatch(/<PERSON_\d{3}>/);
    expect(page.text).toContain('현장 집결 09:00');

    // 예산 문맥이 있는 본문은 통째로 막는다 (명세 F-11 예산 차단 규칙).
    const money = (await api().post(`/events/${EVENT}/docs`).set(as('pm')).send({ title: '정산', bodyMd: '총 예산은 30,000,000원이다.', visibility: 'members' }).expect(201)).body as { id: string };
    const budget = await callTool('member', 'read_wiki_page', { docId: money.id });
    expect(budget.text).not.toContain('30,000,000');
    expect(budget.text).toContain('[REDACTED_BUDGET]');
  });

  it('propose_*는 승인 대기 제안만 저장하고 원본은 바꾸지 않는다. 토큰은 저장 전에 실제 이름으로 되돌린다', async () => {
    const page = await callTool('member', 'query_tasks', { eventId: EVENT });
    expect(page.isError).toBe(false);
    // 같은 사용자 명단이면 토큰은 요청이 달라도 같다. 앞 호출에서 본 토큰을 그대로 돌려보낸다.
    const read = await callTool('member', 'search_wiki', { query: '운영 메모', eventId: EVENT });
    const token = /<PERSON_\d{3}>/.exec(read.text)?.[0] ?? '<PERSON_001>';

    const before = await admin.query(`SELECT count(*)::int AS n FROM event_items WHERE event_id = $1`, [EVENT]);
    const proposed = await callTool('member', 'propose_task_drafts', {
      eventId: EVENT, summary: `${token} 담당 리허설 Task 제안`,
      drafts: [{ kind: 'task', parentId: PROGRAM, title: '리허설 진행' }],
    });
    expect(proposed.isError).toBe(false);
    expect(proposed.structuredContent).toMatchObject({ status: 'pending' });
    const after = await admin.query(`SELECT count(*)::int AS n FROM event_items WHERE event_id = $1`, [EVENT]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
    const saved = await admin.query(`SELECT status, summary FROM ai_proposals WHERE id = $1`, [(proposed.structuredContent as { proposalId: string }).proposalId]);
    expect(saved.rows[0].status).toBe('pending');
    expect(saved.rows[0].summary).not.toMatch(/<PERSON_/);
  });

  it('입력이 틀리면 도구 오류로 답하고, 호출은 ai_calls에 mcp로 남는다', async () => {
    const bad = await callTool('member', 'query_tasks', { eventId: 'not-a-uuid' });
    expect(bad).toMatchObject({ isError: true, text: expect.stringContaining('[400]') });
    const logged = await admin.query(`SELECT model, tool_calls FROM ai_calls WHERE user_id = $1 AND model = 'mcp'`, [U.member]);
    expect(logged.rows.length).toBeGreaterThan(0);
    expect((logged.rows as { tool_calls: { name: string }[] }[]).flatMap((r) => r.tool_calls.map((t) => t.name))).toContain('read_wiki_page');
  });

  it('앱 API 도구는 사용자 권한으로 바로 반영되고, 권한 밖·버전 충돌은 도구 오류다', async () => {
    const list = await rpc('pm', 'tools/list').expect(200);
    const names = list.body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(expect.arrayContaining(['eventsList', 'eventItemsCreate', 'itemsReschedule', 'generalTasksCreate']));
    expect(names).not.toContain('login');

    // 행사 없는 할 일: 만든 사람은 연결한 사용자다.
    const task = await callTool('pm', 'generalTasksCreate', { body: { title: 'MCP로 만든 할 일' } });
    expect(task.isError).toBe(false);
    const stored = await admin.query(`SELECT created_by FROM general_tasks WHERE title = 'MCP로 만든 할 일'`);
    expect(stored.rows).toEqual([{ created_by: U.pm }]);

    // 일정 추가는 행사 멤버만. 다른 행사의 PM은 403이다.
    const item = await callTool('pm', 'eventItemsCreate', { eventId: EVENT, body: { kind: 'task', parentId: PROGRAM, title: 'MCP 일정' } });
    expect(item.isError).toBe(false);
    const created = item.structuredContent as { id: string; version: number; title: string };
    expect(created.title).toBe('MCP 일정');
    const denied = await callTool('other', 'eventItemsCreate', { eventId: EVENT, body: { kind: 'task', parentId: PROGRAM, title: '남의 행사' } });
    expect(denied).toMatchObject({ isError: true });
    expect(denied.text).toMatch(/^\[403\]/);

    // 일정 변경은 version을 검사한다.
    const moved = await callTool('pm', 'itemsReschedule', { id: created.id, body: { startsOn: '2026-05-02', dueOn: '2026-05-02', expectedVersion: created.version } });
    expect(moved.isError).toBe(false);
    const stale = await callTool('pm', 'itemsReschedule', { id: created.id, body: { startsOn: '2026-05-03', dueOn: '2026-05-03', expectedVersion: created.version } });
    expect(stale.text).toMatch(/^\[409\]/);

    // 틀린 인자는 API 검증 오류를 그대로 돌려주고, 호출은 ai_calls에 남는다.
    expect((await callTool('pm', 'generalTasksCreate', { body: {} })).text).toMatch(/^\[400\]/);
    expect((await callTool('pm', 'itemsGet', {})).text).toBe('[400] id가 필요합니다.');
    const logged = await admin.query(`SELECT tool_calls->0->>'name' AS name FROM ai_calls WHERE user_id = $1 AND model = 'mcp'`, [U.pm]);
    expect(logged.rows.map((r) => r.name)).toEqual(expect.arrayContaining(['generalTasksCreate', 'eventItemsCreate', 'itemsReschedule']));
  });

  it('데스크톱 브리지: 앱이 등록한 내 기기에만 명령을 맡기고, 앱이 가져가 결과를 돌려준다', async () => {
    const registered = await api().post('/bridge/devices').set(as('pm')).send({ name: 'macOS 데스크톱' }).expect(201);
    const { id: deviceId, token } = registered.body as { id: string; token: string };
    expect(token).toMatch(/^mice_device_/);
    const device = { Authorization: `Bearer ${token}` };

    const listed = await callTool('pm', 'list_devices', {});
    expect(listed.structuredContent).toEqual({ devices: [{ deviceId, name: 'macOS 데스크톱', online: false, lastSeen: null, app: null }] });
    // 남의 기기는 보이지 않는다.
    expect((await callTool('member', 'list_devices', {})).structuredContent).toEqual({ devices: [] });
    expect((await callTool('member', 'ping_device', { deviceId })).text).toMatch(/^\[404\]/);

    const ping = await callTool('pm', 'ping_device', { deviceId });
    const jobId = (ping.structuredContent as { jobId: string }).jobId;
    expect(ping.structuredContent).toMatchObject({ state: 'queued' });

    // 기기 토큰은 기기 API에만 쓰고, 웹 세션·연결 토큰으로는 기기 API를 쓸 수 없다.
    await api().get('/auth/me').set(device).expect(401);
    await api().get('/v1/commands/next').set(as('pm')).expect(401);
    await api().get('/v1/commands/next').set(agent('pm')).expect(401);
    const next = await api().get('/v1/commands/next').set(device).expect(200);
    expect(next.body).toEqual({ id: jobId, command: 'ping' });
    await api().get('/v1/commands/next').set(device).expect(204);
    await api().post(`/v1/commands/${jobId}/result`).set(device).send({ app_version: '0.1.10', os: 'macos', extra: 1 }).expect(400);
    await api().post(`/v1/commands/${jobId}/result`).set(device).send({ app_version: '0.1.10', os: 'macos' }).expect(204);

    const status = await callTool('pm', 'get_device_status', { deviceId, jobId });
    expect(status.structuredContent).toMatchObject({ online: true, app: { app_version: '0.1.10', os: 'macos' }, job: { jobId, state: 'completed' } });

    // 끊으면 앱은 바로 접근할 수 없고 명령도 맡길 수 없다.
    await api().delete(`/bridge/devices/${deviceId}`).set(as('member')).expect(404);
    await api().delete(`/bridge/devices/${deviceId}`).set(as('pm')).expect(200);
    await api().get('/v1/commands/next').set(device).expect(401);
    expect((await callTool('pm', 'ping_device', { deviceId })).text).toMatch(/^\[404\]/);
    // 기기 등록은 에이전트 도구로 주지 않는다(기기 토큰을 에이전트가 받지 않게).
    expect((await rpc('pm', 'tools/call', { name: 'registerBridgeDevice', arguments: {} }).expect(200)).body.error.code).toBe(-32602);
  });

  it('사용자당 분당 도구 호출 한도를 넘으면 [429] 도구 오류다', async () => {
    const saved = process.env.MCP_REQUESTS_PER_MINUTE;
    process.env.MCP_REQUESTS_PER_MINUTE = '2';
    try {
      for (let i = 0; i < 2; i++) expect((await callTool('admin', 'query_events', {})).isError).toBe(false);
      expect(await callTool('admin', 'query_events', {})).toMatchObject({ isError: true, text: expect.stringContaining('[429]') });
    } finally {
      if (saved === undefined) delete process.env.MCP_REQUESTS_PER_MINUTE;
      else process.env.MCP_REQUESTS_PER_MINUTE = saved;
    }
  });
});
