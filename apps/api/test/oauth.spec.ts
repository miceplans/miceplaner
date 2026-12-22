import 'reflect-metadata';
import { createHash, randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { connectTestAdmin, type TestAdmin } from '@miceplans/db/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { HiworksService } from '../src/auth/hiworks';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = { member: id(3511), other: id(3512), client: id(3513) };
const ORIGIN = 'https://web.example';
const RESOURCE = `${ORIGIN}/mcp`;
const REDIRECT = 'https://muse.example/callback?app=1';

let app: INestApplication;
let admin: TestAdmin;
let isMember = true;
const sessions: Record<string, string> = {};
const api = () => request(app.getHttpServer());
const as = (user: keyof typeof U) => ({ Authorization: `Bearer ${sessions[user]}` });
const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');

const register = async (redirect_uris = [REDIRECT]) =>
  (await api().post('/oauth/register').send({ client_name: 'Muse', redirect_uris, token_endpoint_auth_method: 'client_secret_post' }).expect(201)).body as { client_id: string; token_endpoint_auth_method: string };
const params = (client_id: string) => ({ response_type: 'code', client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 'a b&c', resource: RESOURCE, scope: 'mcp offline_access' });
const approve = async (client_id: string, user: keyof typeof U = 'member') => {
  const res = await api().post('/oauth/decision').set(as(user)).send({ ...params(client_id), approve: true }).expect(200);
  return new URL(res.body.redirectUrl as string);
};
const token = (body: Record<string, string>) => api().post('/oauth/token').type('form').send(body);
const exchange = (client_id: string, code: string, extra: Record<string, string> = {}) =>
  token({ grant_type: 'authorization_code', client_id, code, redirect_uri: REDIRECT, code_verifier: verifier, resource: RESOURCE, ...extra });
const connect = async (user: keyof typeof U = 'member') => {
  const { client_id } = await register();
  const code = (await approve(client_id, user)).searchParams.get('code')!;
  const { body } = await exchange(client_id, code).expect(200);
  return { client_id, code, access: body.access_token as string, refresh: body.refresh_token as string };
};
/** 서버가 스스로 끊은 연결의 감사 기록 사유. */
const revokeReasons = async (client_id: string) =>
  (await admin.query(`SELECT a.detail->>'reason' AS reason FROM audit_log a JOIN oauth_grants g ON g.id::text = a.detail->>'connectionId' AND g.user_id = a.actor_id
    WHERE a.action = 'mcp.connection.revoke' AND g.client_id = $1`, [client_id])).rows.map((r) => r.reason);
const mcp = (access: string) => api().post('/mcp').set('Authorization', `Bearer ${access}`).send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

beforeAll(async () => {
  process.env.MCP_PUBLIC_ORIGIN = ORIGIN;
  admin = await connectTestAdmin(process.env.TEST_PG_ADMIN_URL!);
  for (const [key, uid] of Object.entries(U)) {
    const role = key === 'client' ? 'client' : 'staff';
    await admin.query(`INSERT INTO users (id, name, email, role) VALUES ($1, $2, $2 || '-oauth@x.test', $3)`, [uid, key, role]);
    sessions[key] = await new SignJWT({ role }).setProtectedHeader({ alg: 'HS256' }).setSubject(uid).sign(new TextEncoder().encode(process.env.JWT_SECRET));
  }
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(HiworksService).useValue({ findMember: async (email: string) => (isMember ? { name: 'x', email } : undefined) }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});

afterAll(async () => {
  delete process.env.MCP_PUBLIC_ORIGIN;
  await app.close();
  const users = Object.values(U);
  await admin.query(`DELETE FROM oauth_grants WHERE user_id = ANY($1)`, [users]);
  await admin.query(`DELETE FROM oauth_clients WHERE name IN ('Muse', 'muse.example')`);
  await admin.query(`DELETE FROM audit_log WHERE actor_id = ANY($1)`, [users]);
  await admin.query(`DELETE FROM users WHERE id = ANY($1)`, [users]);
  await admin.end();
});

describe('MCP 주소만으로 연결 (OAuth)', () => {
  it('401 응답에서 인증 서버와 엔드포인트를 찾을 수 있다', async () => {
    const denied = await api().post('/mcp').send({}).expect(401);
    const url = /resource_metadata="([^"]+)"/.exec(denied.headers['www-authenticate']!)![1]!;
    expect(url.startsWith(`${ORIGIN}/`)).toBe(true);
    const resource = await api().get(new URL(url).pathname).expect(200);
    expect(resource.body).toMatchObject({ resource: RESOURCE, authorization_servers: [ORIGIN] });
    const server = await api().get('/.well-known/oauth-authorization-server').expect(200);
    expect(server.body).toMatchObject({ issuer: ORIGIN, authorization_endpoint: `${ORIGIN}/oauth/authorize`, token_endpoint: `${ORIGIN}/oauth/token`, registration_endpoint: `${ORIGIN}/oauth/register`, code_challenge_methods_supported: ['S256'] });
  });

  it('등록 → 허용 → 토큰 → MCP 호출까지 이어지고 연결 목록과 감사 로그에 남는다', async () => {
    const client = await register();
    expect(client.token_endpoint_auth_method).toBe('none');
    const info = await api().get('/oauth/request').query(params(client.client_id)).set(as('member')).expect(200);
    expect(info.body).toEqual({ clientName: 'Muse', redirectHost: 'muse.example' });
    const back = await approve(client.client_id);
    expect(back.href.startsWith('https://muse.example/callback?app=1&code=')).toBe(true);
    expect(back.searchParams.get('state')).toBe('a b&c');
    expect(back.searchParams.get('iss')).toBe(ORIGIN);

    // 토큰 교환 전에는 연결로 보이지 않는다.
    expect((await api().get('/mcp-connections').set(as('member')).expect(200)).body.connections).toEqual([]);
    const issued = await exchange(client.client_id, back.searchParams.get('code')!).expect(200);
    expect(issued.headers['cache-control']).toBe('no-store');
    expect(issued.body).toMatchObject({ token_type: 'Bearer', expires_in: 3600 });
    expect((await mcp(issued.body.access_token).expect(200)).body.result.tools.length).toBeGreaterThan(0);

    const list = (await api().get('/mcp-connections').set(as('member')).expect(200)).body;
    expect(list).toMatchObject({ mcpUrl: RESOURCE, connections: [{ clientName: 'Muse', redirectHost: 'muse.example' }] });
    expect(list.connections[0].lastUsedAt).not.toBeNull();
    const days = (Date.parse(list.connections[0].expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThanOrEqual(90);
    const audit = await admin.query(`SELECT 1 FROM audit_log WHERE actor_id = $1 AND action = 'mcp.connection.approve'`, [U.member]);
    expect(audit.rows).toHaveLength(1);
    // 원문은 어디에도 저장하지 않는다.
    const stored = await admin.query(`SELECT hash FROM oauth_tokens WHERE hash = ANY($1)`, [[issued.body.access_token, issued.body.refresh_token]]);
    expect(stored.rows).toEqual([]);
  });

  it('연결 토큰은 일반 API에 쓸 수 없고, 끊으면 바로 막힌다. 남의 연결은 보거나 끊을 수 없다', async () => {
    const c = await connect('other');
    await api().get('/auth/me').set('Authorization', `Bearer ${c.access}`).expect(401);
    await mcp(c.refresh).expect(401);
    const mine = (await api().get('/mcp-connections').set(as('other')).expect(200)).body.connections as { id: string }[];
    expect(mine).toHaveLength(1);
    await api().delete(`/mcp-connections/${mine[0]!.id}`).set(as('member')).expect(404);
    await mcp(c.access).expect(200);
    await api().delete(`/mcp-connections/${mine[0]!.id}`).set(as('other')).expect(200);
    await mcp(c.access).expect(401);
    expect((await token({ grant_type: 'refresh_token', client_id: c.client_id, refresh_token: c.refresh }).expect(400)).body.error).toBe('invalid_grant');
  });

  it('코드는 한 번만, 맞는 PKCE·주소·클라이언트로만 바꾼다. 재사용하면 연결을 끊는다', async () => {
    const { client_id } = await register();
    const other = await register();
    const code = (await approve(client_id)).searchParams.get('code')!;
    const bad = [
      [client_id, { code_verifier: 'x'.repeat(43) }], [client_id, { redirect_uri: 'https://muse.example/other' }], [other.client_id, {}],
    ] as const;
    for (const [client, extra] of bad) expect((await exchange(client, code, extra).expect(400)).body.error).toBe('invalid_grant');
    expect((await exchange(client_id, code, { resource: 'https://other.example/mcp' }).expect(400)).body.error).toBe('invalid_target');
    const ok = await exchange(client_id, code).expect(200);
    await exchange(client_id, code).expect(400);
    await mcp(ok.body.access_token).expect(401);
    expect(await revokeReasons(client_id)).toEqual(['code_reuse']);
  });

  it('만료된 코드와 접근 토큰은 거부한다', async () => {
    const { client_id } = await register();
    const code = (await approve(client_id)).searchParams.get('code')!;
    await admin.query(`UPDATE oauth_grants SET code_expires_at = now() WHERE client_id = $1`, [client_id]);
    await exchange(client_id, code).expect(400);
    const c = await connect();
    await admin.query(`UPDATE oauth_tokens SET expires_at = now() WHERE kind = 'access' AND grant_id = (SELECT id FROM oauth_grants WHERE client_id = $1)`, [c.client_id]);
    await mcp(c.access).expect(401);
    await admin.query(`UPDATE oauth_grants SET expires_at = now() WHERE client_id = $1`, [c.client_id]);
    await token({ grant_type: 'refresh_token', client_id: c.client_id, refresh_token: c.refresh }).expect(400);
  });

  it('갱신 토큰은 바뀌고, 60초가 지난 재사용은 연결을 끊는다', async () => {
    const c = await connect();
    const refresh = (value: string) => token({ grant_type: 'refresh_token', client_id: c.client_id, refresh_token: value });
    const next = await refresh(c.refresh).expect(200);
    expect(next.body.refresh_token).not.toBe(c.refresh);
    // 응답을 잃은 에이전트가 바로 다시 보내는 경우는 허용한다.
    await refresh(c.refresh).expect(200);
    await mcp(next.body.access_token).expect(200);
    await admin.query(`UPDATE oauth_tokens SET used_at = now() - interval '61 seconds' WHERE used_at IS NOT NULL`);
    await refresh(c.refresh).expect(400);
    await mcp(next.body.access_token).expect(401);
    expect(await revokeReasons(c.client_id)).toEqual(['refresh_reuse']);
  });

  it('하이웍스 구성원이 아니면 갱신할 수 없고, 퇴사 처리되면 바로 막힌다', async () => {
    const c = await connect();
    isMember = false;
    try {
      await token({ grant_type: 'refresh_token', client_id: c.client_id, refresh_token: c.refresh }).expect(400);
    } finally {
      isMember = true;
    }
    await admin.query(`UPDATE users SET employment_status = 'departed', departed_at = now() WHERE id = $1`, [U.member]);
    try {
      await mcp(c.access).expect(401);
    } finally {
      await admin.query(`UPDATE users SET employment_status = 'active', departed_at = NULL WHERE id = $1`, [U.member]);
    }
  });

  it('Client와 비로그인은 허용할 수 없고, 등록하지 않은 주소로는 보내지 않는다', async () => {
    const { client_id } = await register();
    const body = { ...params(client_id), approve: true };
    await api().post('/oauth/decision').send(body).expect(401);
    await api().post('/oauth/decision').set(as('client')).send(body).expect(403);
    await api().get('/mcp-connections').set(as('client')).expect(403);
    await api().post('/oauth/decision').set(as('member')).send({ ...body, redirect_uri: 'https://evil.example/' }).expect(400);
    await api().post('/oauth/decision').set(as('member')).send({ ...body, code_challenge_method: 'plain' }).expect(400);
    await api().post('/oauth/decision').set(as('member')).send({ ...body, client_id: id(9) }).expect(404);
    const denied = await api().post('/oauth/decision').set(as('member')).send({ ...body, approve: false }).expect(200);
    expect(new URL(denied.body.redirectUrl).searchParams.get('error')).toBe('access_denied');
    for (const uri of ['javascript:alert(1)', 'http://evil.example/cb', 'https://a.example/#x']) {
      expect((await api().post('/oauth/register').send({ redirect_uris: [uri] }).expect(400)).body.error).toBe('invalid_redirect_uri');
    }
    expect((await token({ grant_type: 'password' }).expect(400)).body.error).toBe('unsupported_grant_type');
  });
});
