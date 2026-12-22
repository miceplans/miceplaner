import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOauthGrant, exchangeOauthCode, findOauthTokenUser, listMcpConnections, registerOauthClient, revokeMcpConnection, withContext, type DbContext } from '../src';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = { a: id(99801), admin: id(99802) };
const ctx = (userId: string, role: DbContext['role']): DbContext => ({ workspaceId: 'w1', userId, role });
const as = { a: ctx(U.a, 'staff'), admin: ctx(U.admin, 'super_admin'), anonymous: ctx('', 'client') };
const h = (c: string) => c.repeat(64);
const REDIRECT = 'https://agent.example/cb';

let app: pg.Pool;
let admin: pg.Pool;
let clientId: string;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: process.env.TEST_PG_ADMIN_URL });
  app = new pg.Pool({ connectionString: process.env.TEST_PG_APP_URL });
  await admin.query(`INSERT INTO users (id, name, email, role) VALUES ($1, '연결직원', 'oauth-a@x.test', 'staff'), ($2, '연결관리자', 'oauth-admin@x.test', 'super_admin')`, [U.a, U.admin]);
  clientId = await withContext(app, as.anonymous, (db) => registerOauthClient(db, 'Agent', [REDIRECT]));
  await withContext(app, as.a, (db) => createOauthGrant(db, { userId: U.a, clientId, clientName: 'Agent', redirectUri: REDIRECT, codeHash: h('a'), codeChallenge: 'ch' }));
  await withContext(app, as.anonymous, (db) => exchangeOauthCode(db, { codeHash: h('a'), clientId, redirectUri: REDIRECT, challenge: 'ch', accessHash: h('b'), refreshHash: h('c') }));
});
afterAll(async () => { await app.end(); await admin.end(); });

describe('에이전트 연결 RLS (F-11)', () => {
  it('앱 역할은 토큰 표와 코드 해시를 직접 읽거나 쓸 수 없고, 내부 발급 함수도 부를 수 없다', async () => {
    for (const sql of [
      'SELECT * FROM oauth_tokens', 'SELECT code_hash FROM oauth_grants', `UPDATE oauth_grants SET expires_at = now() + interval '1 year'`,
      `INSERT INTO oauth_clients (name, redirect_uris) VALUES ('x', '{https://x.example}')`, `SELECT oauth_issue_tokens(NULL::oauth_grants, '${h('1')}', '${h('2')}')`,
    ]) await expect(withContext(app, as.a, (db) => db.query(sql)), sql).rejects.toMatchObject({ code: '42501' });
  });

  it('연결은 본인만 보고, 만들고, 끊는다. 최고 관리자도 남의 연결은 다룰 수 없다', async () => {
    await expect(withContext(app, as.admin, (db) => createOauthGrant(db, { userId: U.a, clientId, clientName: 'Agent', redirectUri: REDIRECT, codeHash: h('d'), codeChallenge: 'ch' }))).rejects.toMatchObject({ code: '42501' });
    expect(await withContext(app, as.admin, listMcpConnections)).toEqual([]);
    const [mine] = await withContext(app, as.a, listMcpConnections);
    expect(mine).toMatchObject({ clientName: 'Agent' });
    expect(await withContext(app, as.admin, (db) => revokeMcpConnection(db, U.admin, mine!.id))).toBe(false);
    expect(await withContext(app, as.anonymous, (db) => findOauthTokenUser(db, h('b'), 'access'))).toBe(U.a);
    expect(await withContext(app, as.anonymous, (db) => findOauthTokenUser(db, h('b'), 'refresh'))).toBeNull();
    expect(await withContext(app, as.a, (db) => revokeMcpConnection(db, U.a, mine!.id))).toBe(true);
    expect(await withContext(app, as.anonymous, (db) => findOauthTokenUser(db, h('b'), 'access'))).toBeNull();
  });

  it('끊은 연결은 되살릴 수 없다', async () => {
    await expect(withContext(app, as.a, (db) => db.query('UPDATE oauth_grants SET revoked_at = NULL'))).rejects.toMatchObject({ code: '42501' });
  });
});
