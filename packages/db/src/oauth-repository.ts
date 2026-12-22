import type { PoolClient } from 'pg';

export type OauthClientRow = { id: string; name: string; redirectUris: string[] };
export type McpConnectionRow = { id: string; clientName: string; redirectUri: string; connectedAt: Date; lastUsedAt: Date | null; expiresAt: Date };

/** 코드·토큰 인자는 모두 SHA-256 해시다. 원문은 DB에 넘기지 않는다. */
export async function registerOauthClient(db: PoolClient, name: string, redirectUris: string[]): Promise<string> {
  const { rows } = await db.query<{ id: string }>('SELECT oauth_register_client($1, $2) AS id', [name, redirectUris]);
  return rows[0]!.id;
}

export async function getOauthClient(db: PoolClient, id: string): Promise<OauthClientRow | undefined> {
  const { rows } = await db.query<OauthClientRow>('SELECT id, name, redirect_uris AS "redirectUris" FROM oauth_clients WHERE id = $1', [id]);
  return rows[0];
}

/** 사용자가 허용한 연결을 만든다. 감사 로그 대상이다(외부 모델에 데이터 접근을 여는 권한 변경). */
export async function createOauthGrant(db: PoolClient, grant: { userId: string; clientId: string; clientName: string; redirectUri: string; codeHash: string; codeChallenge: string }): Promise<void> {
  await db.query(
    'INSERT INTO oauth_grants (user_id, client_id, redirect_uri, code_hash, code_challenge) VALUES ($1, $2, $3, $4, $5)',
    [grant.userId, grant.clientId, grant.redirectUri, grant.codeHash, grant.codeChallenge],
  );
  await db.query(`INSERT INTO audit_log (actor_id, action, detail) VALUES ($1, 'mcp.connection.approve', $2)`, [
    grant.userId, JSON.stringify({ clientId: grant.clientId, clientName: grant.clientName, redirectUri: grant.redirectUri }),
  ]);
}

/** 성공하면 접근 토큰의 남은 수명(초), 실패하면 null. */
export async function exchangeOauthCode(db: PoolClient, input: { codeHash: string; clientId: string; redirectUri: string; challenge: string; accessHash: string; refreshHash: string }): Promise<number | null> {
  const { rows } = await db.query<{ ttl: number | null }>('SELECT oauth_exchange_code($1, $2, $3, $4, $5, $6) AS ttl', [
    input.codeHash, input.clientId, input.redirectUri, input.challenge, input.accessHash, input.refreshHash,
  ]);
  return rows[0]!.ttl;
}

export async function refreshOauthToken(db: PoolClient, input: { hash: string; clientId: string; accessHash: string; refreshHash: string }): Promise<number | null> {
  const { rows } = await db.query<{ ttl: number | null }>('SELECT oauth_refresh($1, $2, $3, $4) AS ttl', [input.hash, input.clientId, input.accessHash, input.refreshHash]);
  return rows[0]!.ttl;
}

export async function findOauthTokenUser(db: PoolClient, hash: string, kind: 'access' | 'refresh'): Promise<string | null> {
  const { rows } = await db.query<{ userId: string | null }>('SELECT oauth_token_user($1, $2) AS "userId"', [hash, kind]);
  return rows[0]!.userId;
}

/** 본인의 살아 있는 연결 (RLS). 토큰 교환까지 끝난 것만 보여 준다. */
export async function listMcpConnections(db: PoolClient): Promise<McpConnectionRow[]> {
  const { rows } = await db.query<McpConnectionRow>(
    `SELECT g.id, c.name AS "clientName", g.redirect_uri AS "redirectUri", g.connected_at AS "connectedAt", g.last_used_at AS "lastUsedAt", g.expires_at AS "expiresAt"
     FROM oauth_grants g JOIN oauth_clients c ON c.id = g.client_id
     WHERE g.connected_at IS NOT NULL AND g.revoked_at IS NULL AND g.expires_at > now() ORDER BY g.connected_at DESC, g.id`,
  );
  return rows;
}

export async function revokeMcpConnection(db: PoolClient, userId: string, id: string): Promise<boolean> {
  const { rowCount } = await db.query('UPDATE oauth_grants SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [id]);
  if (!rowCount) return false;
  await db.query(`INSERT INTO audit_log (actor_id, action, detail) VALUES ($1, 'mcp.connection.revoke', $2)`, [userId, JSON.stringify({ connectionId: id })]);
  return true;
}
