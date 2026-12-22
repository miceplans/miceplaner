import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bridgeDeviceStatus, claimBridgeJob, enqueueBridgeJob, findBridgeDevice, finishBridgeJob, listBridgeDevices, readBridgeJob, registerBridgeDevice, revokeBridgeDevice, withContext, type DbContext,
} from '../src';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = { a: id(99811), b: id(99812), admin: id(99813) };
const ctx = (userId: string, role: DbContext['role'], bridgeDeviceId?: string): DbContext => ({ workspaceId: 'w1', userId, role, bridgeDeviceId });
const h = (c: string) => c.repeat(64);

let app: pg.Pool;
let admin: pg.Pool;
let device: string;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: process.env.TEST_PG_ADMIN_URL });
  app = new pg.Pool({ connectionString: process.env.TEST_PG_APP_URL });
  // 최고 관리자는 사용자 행 없이 컨텍스트로만 쓴다. 행을 만들면 동시에 도는 다른 스펙이 최고 관리자 전원에게 보내는 알림과 엉킨다.
  await admin.query(`INSERT INTO users (id, name, email, role) VALUES ($1, '기기A', 'bridge-a@x.test', 'staff'), ($2, '기기B', 'bridge-b@x.test', 'staff')`, [U.a, U.b]);
  device = await withContext(app, ctx(U.a, 'staff'), (db) => registerBridgeDevice(db, U.a, 'macOS', h('a')));
});
afterAll(async () => {
  await admin.query('DELETE FROM bridge_jobs WHERE owner_id = ANY($1)', [Object.values(U)]);
  await admin.query('DELETE FROM bridge_devices WHERE owner_id = ANY($1)', [Object.values(U)]);
  await admin.query('DELETE FROM audit_log WHERE actor_id = ANY($1)', [Object.values(U)]);
  await admin.query('DELETE FROM users WHERE id = ANY($1)', [Object.values(U)]);
  await app.end();
  await admin.end();
});

describe('데스크톱 브리지 RLS (F-11)', () => {
  it('토큰 해시는 읽을 수 없고, 남의 기기는 보거나 명령을 맡기거나 끊을 수 없다. 최고 관리자도 마찬가지다', async () => {
    await expect(withContext(app, ctx(U.a, 'staff'), (db) => db.query('SELECT token_hash FROM bridge_devices'))).rejects.toMatchObject({ code: '42501' });
    await expect(withContext(app, ctx(U.b, 'staff'), (db) => registerBridgeDevice(db, U.a, '남의 것', h('b')))).rejects.toMatchObject({ code: '42501' });
    for (const who of [ctx(U.b, 'staff'), ctx(U.admin, 'super_admin')]) {
      expect(await withContext(app, who, listBridgeDevices)).toEqual([]);
      expect(await withContext(app, who, (db) => bridgeDeviceStatus(db, device))).toBeUndefined();
      await expect(withContext(app, who, (db) => enqueueBridgeJob(db, who.userId, device, id(99901), 'ping'))).rejects.toMatchObject({ code: '42501' });
      expect(await withContext(app, who, (db) => revokeBridgeDevice(db, who.userId, device))).toBe(false);
    }
    expect(await withContext(app, ctx('', 'client'), (db) => findBridgeDevice(db, h('a')))).toEqual({ deviceId: device, ownerId: U.a });
  });

  it('명령은 기기 요청만 가져가고 결과를 한 번만 기록한다. 접속 시각도 그 기기만 바꾼다', async () => {
    const owner = ctx(U.a, 'staff');
    const onDevice = ctx(U.a, 'staff', device);
    const job = await withContext(app, owner, (db) => enqueueBridgeJob(db, U.a, device, id(99902), 'ping'));
    expect(job).toMatchObject({ state: 'queued' });
    // 같은 id로 다시 맡기면 새로 만들지 않는다.
    expect(await withContext(app, owner, (db) => enqueueBridgeJob(db, U.a, device, id(99902), 'ping'))).toMatchObject({ jobId: id(99902) });

    // 기기 컨텍스트가 아니면 가져가지 못한다.
    await expect(withContext(app, owner, (db) => claimBridgeJob(db, device))).rejects.toMatchObject({ code: '42501' });
    expect(await withContext(app, onDevice, (db) => claimBridgeJob(db, device))).toEqual({ id: id(99902), command: 'ping' });
    expect(await withContext(app, onDevice, (db) => claimBridgeJob(db, device))).toBeUndefined();
    expect(await withContext(app, owner, (db) => finishBridgeJob(db, device, id(99902), { os: 'macos' }))).toBe(false);
    expect(await withContext(app, onDevice, (db) => finishBridgeJob(db, device, id(99902), { app_version: '1.0.0', os: 'macos' }))).toBe(true);
    expect(await withContext(app, onDevice, (db) => finishBridgeJob(db, device, id(99902), { app_version: '1.0.0', os: 'macos' }))).toBe(true);
    expect(await withContext(app, onDevice, (db) => finishBridgeJob(db, device, id(99902), { app_version: '2.0.0', os: 'macos' }))).toBe(false);
    expect(await withContext(app, owner, (db) => readBridgeJob(db, device, id(99902)))).toMatchObject({ state: 'completed', result: { app_version: '1.0.0' } });
    expect(await withContext(app, owner, (db) => bridgeDeviceStatus(db, device))).toMatchObject({ online: true, app: { app_version: '1.0.0' } });
  });

  it('끊은 기기는 되살리거나 명령을 받을 수 없다', async () => {
    const owner = ctx(U.a, 'staff');
    expect(await withContext(app, owner, (db) => revokeBridgeDevice(db, U.a, device))).toBe(true);
    await expect(withContext(app, owner, (db) => db.query('UPDATE bridge_devices SET revoked_at = NULL WHERE id = $1', [device]))).rejects.toMatchObject({ code: '42501' });
    await expect(withContext(app, owner, (db) => enqueueBridgeJob(db, U.a, device, id(99903), 'ping'))).rejects.toMatchObject({ code: '42501' });
    expect(await withContext(app, ctx('', 'client'), (db) => findBridgeDevice(db, h('a')))).toBeUndefined();
    const audit = await admin.query(`SELECT action FROM audit_log WHERE actor_id = $1 AND action LIKE 'bridge.%' ORDER BY id`, [U.a]);
    expect(audit.rows.map((r) => r.action)).toEqual(['bridge.device.register', 'bridge.device.revoke']);
  });
});
