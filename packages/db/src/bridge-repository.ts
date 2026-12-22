import type { PoolClient } from 'pg';

/** 데스크톱 브리지 (0046_bridge.sql). 토큰 인자는 SHA-256 해시다. */
export type BridgeDeviceRow = { id: string; name: string; createdAt: Date; lastSeen: Date | null };
export type BridgeJobRow = { jobId: string; state: 'queued' | 'running' | 'completed' | 'expired'; result: unknown };

/** 기기를 등록한다. 감사 로그 대상이다(외부 에이전트가 이 PC에 명령을 맡길 수 있게 된다). */
export async function registerBridgeDevice(db: PoolClient, userId: string, name: string, tokenHash: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>('INSERT INTO bridge_devices (owner_id, name, token_hash) VALUES ($1, $2, $3) RETURNING id', [userId, name, tokenHash]);
  const id = rows[0]!.id;
  await db.query(`INSERT INTO audit_log (actor_id, action, detail) VALUES ($1, 'bridge.device.register', $2)`, [userId, JSON.stringify({ deviceId: id, name })]);
  return id;
}

export async function listBridgeDevices(db: PoolClient): Promise<BridgeDeviceRow[]> {
  const { rows } = await db.query<BridgeDeviceRow>(
    `SELECT id, name, created_at AS "createdAt", last_seen AS "lastSeen" FROM bridge_devices WHERE revoked_at IS NULL ORDER BY created_at DESC, id`,
  );
  return rows;
}

export async function revokeBridgeDevice(db: PoolClient, userId: string, id: string): Promise<boolean> {
  const { rowCount } = await db.query('UPDATE bridge_devices SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [id]);
  if (!rowCount) return false;
  await db.query(`INSERT INTO audit_log (actor_id, action, detail) VALUES ($1, 'bridge.device.revoke', $2)`, [userId, JSON.stringify({ deviceId: id })]);
  return true;
}

export async function findBridgeDevice(db: PoolClient, tokenHash: string): Promise<{ deviceId: string; ownerId: string } | undefined> {
  const { rows } = await db.query<{ deviceId: string; ownerId: string }>('SELECT device_id AS "deviceId", owner_id AS "ownerId" FROM bridge_device_by_token($1)', [tokenHash]);
  return rows[0];
}

const JOB_STATE = `CASE WHEN result IS NOT NULL THEN 'completed' WHEN expires_at <= now() THEN 'expired' WHEN claimed_at IS NULL THEN 'queued' ELSE 'running' END`;

export async function readBridgeJob(db: PoolClient, deviceId: string, jobId: string): Promise<BridgeJobRow | undefined> {
  const { rows } = await db.query<BridgeJobRow>(`SELECT id AS "jobId", ${JOB_STATE} AS state, result FROM bridge_jobs WHERE device_id = $1 AND id = $2`, [deviceId, jobId]);
  return rows[0];
}

/** 같은 명령 id로 다시 부르면 새로 만들지 않고 기존 작업을 돌려준다. 다른 기기에서 쓴 id면 undefined다. */
export async function enqueueBridgeJob(db: PoolClient, userId: string, deviceId: string, jobId: string, command: 'ping'): Promise<BridgeJobRow | undefined> {
  await db.query('INSERT INTO bridge_jobs (id, device_id, owner_id, command) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING', [jobId, deviceId, userId, command]);
  return readBridgeJob(db, deviceId, jobId);
}

/** 본인의 살아 있는 기기 상태. 마지막 접속 45초 안이면 연결된 것으로 본다(앱은 15초마다 확인한다). */
export async function bridgeDeviceStatus(db: PoolClient, deviceId: string) {
  const { rows } = await db.query<{ id: string; name: string; lastSeen: Date | null; online: boolean; app: unknown }>(
    `SELECT d.id, d.name, d.last_seen AS "lastSeen", coalesce(d.last_seen > now() - interval '45 seconds', false) AS online,
       (SELECT j.result FROM bridge_jobs j WHERE j.device_id = d.id AND j.result IS NOT NULL ORDER BY j.claimed_at DESC LIMIT 1) AS app
     FROM bridge_devices d WHERE d.id = $1 AND d.revoked_at IS NULL`,
    [deviceId],
  );
  return rows[0];
}

/** 기기 요청 전용: 접속 시각을 남기고 가장 오래된 대기 명령 하나를 가져간다. */
export async function claimBridgeJob(db: PoolClient, deviceId: string): Promise<{ id: string; command: string } | undefined> {
  await db.query('UPDATE bridge_devices SET last_seen = now() WHERE id = $1', [deviceId]);
  const { rows } = await db.query<{ id: string; command: string }>(
    `UPDATE bridge_jobs SET claimed_at = now() WHERE id = (
       SELECT id FROM bridge_jobs WHERE device_id = $1 AND claimed_at IS NULL AND expires_at > now() ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
     ) RETURNING id, command`,
    [deviceId],
  );
  return rows[0];
}

/** 기기 요청 전용: 결과를 한 번만 기록한다. 같은 결과를 다시 보내면 성공으로 본다(응답 유실 재전송). */
export async function finishBridgeJob(db: PoolClient, deviceId: string, jobId: string, result: unknown): Promise<boolean> {
  const args = [deviceId, jobId, JSON.stringify(result)];
  const updated = await db.query('UPDATE bridge_jobs SET result = $3 WHERE device_id = $1 AND id = $2 AND claimed_at IS NOT NULL AND result IS NULL AND expires_at > now()', args);
  if (updated.rowCount) return true;
  return Boolean((await db.query('SELECT 1 FROM bridge_jobs WHERE device_id = $1 AND id = $2 AND result = $3::jsonb', args)).rowCount);
}
