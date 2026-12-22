import 'reflect-metadata';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { promisify } from 'node:util';
import { SignJWT } from 'jose';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { connectTestAdmin, type TestAdmin } from '@miceplans/db/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';

/**
 * 데스크톱 앱(Rust)과 실제 API가 HTTPS로 주고받는지 본다. cargo와 OS 키체인이 필요해 BRIDGE_RUST_TEST=1일 때만 돈다.
 * 인증서와 개인키는 테스트 프로세스 메모리에만 두고, 키체인에는 별도 테스트 서비스 이름으로 잠깐 쓰고 지운다.
 */
const run = process.env.BRIDGE_RUST_TEST === '1';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USER = id(3611);
const AGENT = id(3612);
const ACCESS = 'mice_access_bridge-rust';
const hash = (v: string) => createHash('sha256').update(v).digest('hex');

let app: INestApplication;
let admin: TestAdmin;

describe.runIf(run)('데스크톱 브리지 Rust 왕복 (HTTPS)', () => {
  beforeAll(async () => {
    admin = await connectTestAdmin(process.env.TEST_PG_ADMIN_URL!);
    await admin.query(`INSERT INTO users (id, name, email, role) VALUES ($1, '브리지', 'bridge-rust@x.test', 'staff')`, [USER]);
    await admin.query(`INSERT INTO oauth_clients (id, name, redirect_uris) VALUES ($1, 'Muse', '{https://muse.example/cb}')`, [AGENT]);
    await admin.query(
      `WITH g AS (INSERT INTO oauth_grants (user_id, client_id, redirect_uri, code_hash, code_challenge, connected_at) VALUES ($1, $2, 'https://muse.example/cb', $3, 'x', now()) RETURNING id)
       INSERT INTO oauth_tokens (hash, grant_id, kind, expires_at) SELECT $4, id, 'access', now() + interval '1 hour' FROM g`,
      [USER, AGENT, hash('bridge-rust-code'), hash(ACCESS)],
    );
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await admin.query('DELETE FROM bridge_jobs WHERE owner_id = $1', [USER]);
    await admin.query('DELETE FROM bridge_devices WHERE owner_id = $1', [USER]);
    await admin.query('DELETE FROM audit_log WHERE actor_id = $1', [USER]);
    await admin.query('DELETE FROM ai_calls WHERE user_id = $1', [USER]);
    await admin.query('DELETE FROM oauth_grants WHERE user_id = $1', [USER]);
    await admin.query('DELETE FROM oauth_clients WHERE id = $1', [AGENT]);
    await admin.query('DELETE FROM users WHERE id = $1', [USER]);
    await admin.end();
  });

  it('에이전트가 맡긴 ping을 Rust 수신 루프가 가져가 결과를 돌려준다', async () => {
    const { stdout } = await promisify(execFile)('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', '-', '-out', '-', '-days', '1',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-addext', 'basicConstraints=critical,CA:FALSE',
    ]);
    const start = stdout.indexOf('-----BEGIN CERTIFICATE-----');
    const cert = stdout.slice(start);
    const server = createServer({ key: stdout.slice(0, start), cert }, app.getHttpAdapter().getInstance());
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('HTTPS 테스트 포트 없음');
      const url = `https://127.0.0.1:${address.port}`;
      const session = await new SignJWT({ role: 'staff' }).setProtectedHeader({ alg: 'HS256' }).setSubject(USER).sign(new TextEncoder().encode(process.env.JWT_SECRET));
      const device = await request(url).post('/bridge/devices').ca(cert).set('Authorization', `Bearer ${session}`).send({ name: '테스트 기기' }).expect(201);
      const tool = (name: string, args: object) =>
        request(url).post('/mcp').ca(cert).set('Authorization', `Bearer ${ACCESS}`).send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }).expect(200);
      const commandId = id(3613);
      const queued = await tool('ping_device', { deviceId: device.body.id, commandId });
      expect(queued.body.result.structuredContent).toMatchObject({ jobId: commandId, state: 'queued' });
      await promisify(execFile)('cargo', ['test', '--locked', '--manifest-path', '../desktop/src-tauri/Cargo.toml', 'rust_roundtrip', '--', '--ignored'], {
        env: { ...process.env, TEST_BRIDGE_URL: url, TEST_BRIDGE_CERT: cert, TEST_BRIDGE_DEVICE: device.body.id, TEST_BRIDGE_TOKEN: device.body.token },
      });
      const status = await tool('get_device_status', { deviceId: device.body.id, jobId: commandId });
      expect(status.body.result.structuredContent).toMatchObject({ online: true, job: { state: 'completed', result: { app_version: '1.2.3' } } });
    } finally {
      server.close();
    }
  }, 600_000);
});
