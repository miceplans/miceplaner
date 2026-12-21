-- 외부 AI 에이전트의 MCP 연결(OAuth, 명세 F-11, 2026-12-21 결정).
-- 코드·토큰은 SHA-256 해시로만 저장한다. 토큰 요청은 로그인 세션이 없으므로, 비밀 해시를 아는 호출만 처리하는
-- 고정 입력 SECURITY DEFINER 함수로만 다룬다. 앱 역할은 토큰 표를 직접 읽거나 쓸 수 없다.

CREATE TABLE oauth_clients (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  redirect_uris text[] NOT NULL CHECK (cardinality(redirect_uris) BETWEEN 1 AND 10),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE oauth_grants (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users (id),
  client_id       uuid NOT NULL REFERENCES oauth_clients (id),
  redirect_uri    text NOT NULL CHECK (char_length(redirect_uri) <= 2000),
  code_hash       text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  code_challenge  text NOT NULL,
  code_expires_at timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
  created_at      timestamptz NOT NULL DEFAULT now(),
  connected_at    timestamptz,
  last_used_at    timestamptz,
  expires_at      timestamptz NOT NULL DEFAULT now() + interval '90 days',
  revoked_at      timestamptz
);
CREATE INDEX oauth_grants_user ON oauth_grants (user_id, connected_at);
CREATE INDEX oauth_grants_client ON oauth_grants (client_id);

CREATE TABLE oauth_tokens (
  hash       text PRIMARY KEY CHECK (hash ~ '^[0-9a-f]{64}$'),
  grant_id   uuid NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('access', 'refresh')),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX oauth_tokens_grant ON oauth_tokens (grant_id);

ALTER TABLE oauth_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_clients FORCE ROW LEVEL SECURITY;
ALTER TABLE oauth_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_grants FORCE ROW LEVEL SECURITY;
ALTER TABLE oauth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_tokens FORCE ROW LEVEL SECURITY;
REVOKE ALL ON oauth_tokens FROM PUBLIC, miceplans_app;

-- 클라이언트 이름·주소는 비밀이 아니지만 내부 직원의 허용 화면에서만 읽는다.
CREATE POLICY oauth_clients_select ON oauth_clients FOR SELECT USING (is_internal());
GRANT SELECT ON oauth_clients TO miceplans_app;

-- 연결은 본인 것만 보고, 허용하고, 끊는다. 최고 관리자도 남의 연결은 볼 수 없다.
CREATE POLICY oauth_grants_select ON oauth_grants FOR SELECT USING (is_internal() AND user_id = app_user_id());
CREATE POLICY oauth_grants_insert ON oauth_grants FOR INSERT WITH CHECK (is_internal() AND user_id = app_user_id());
CREATE POLICY oauth_grants_update ON oauth_grants FOR UPDATE
  USING (is_internal() AND user_id = app_user_id()) WITH CHECK (user_id = app_user_id() AND revoked_at IS NOT NULL);
GRANT SELECT (id, user_id, client_id, redirect_uri, connected_at, last_used_at, expires_at, revoked_at),
  INSERT (user_id, client_id, redirect_uri, code_hash, code_challenge), UPDATE (revoked_at) ON oauth_grants TO miceplans_app;

-- 동적 등록은 로그인 전에 일어난다. 연결로 이어지지 않은 오래된 등록은 가끔 정리한다.
CREATE FUNCTION oauth_register_client(p_name text, p_redirect_uris text[]) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
BEGIN
  IF random() < 0.05 THEN
    DELETE FROM oauth_clients c WHERE c.created_at < now() - interval '30 days'
      AND NOT EXISTS (SELECT 1 FROM oauth_grants g WHERE g.client_id = c.id);
  END IF;
  INSERT INTO oauth_clients (name, redirect_uris) VALUES (p_name, p_redirect_uris) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- 내부 전용: 연결에 새 접근 토큰(1시간)과 갱신 토큰(연결 만료일까지)을 단다. 직접 호출로 토큰을 만들 수 없게 호출자 권한으로 둔다.
CREATE FUNCTION oauth_issue_tokens(p_grant oauth_grants, p_access_hash text, p_refresh_hash text) RETURNS integer
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_access_until timestamptz := least(now() + interval '1 hour', p_grant.expires_at);
BEGIN
  DELETE FROM oauth_tokens WHERE grant_id = p_grant.id AND (expires_at <= now() OR used_at < now() - interval '7 days');
  INSERT INTO oauth_tokens (hash, grant_id, kind, expires_at) VALUES
    (p_access_hash, p_grant.id, 'access', v_access_until), (p_refresh_hash, p_grant.id, 'refresh', p_grant.expires_at);
  RETURN floor(extract(epoch FROM v_access_until - now()))::integer;
END $$;

-- 인가 코드를 한 번만 토큰으로 바꾼다. 이미 쓴 코드가 다시 오면 탈취로 보고 연결을 끊는다. 실패는 NULL이다.
CREATE FUNCTION oauth_exchange_code(p_code_hash text, p_client_id uuid, p_redirect_uri text, p_challenge text, p_access_hash text, p_refresh_hash text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_grant oauth_grants;
BEGIN
  SELECT * INTO v_grant FROM oauth_grants WHERE code_hash = p_code_hash AND client_id = p_client_id FOR UPDATE;
  IF NOT FOUND OR v_grant.revoked_at IS NOT NULL THEN RETURN NULL; END IF;
  IF v_grant.connected_at IS NOT NULL THEN
    UPDATE oauth_grants SET revoked_at = now() WHERE id = v_grant.id;
    INSERT INTO audit_log (actor_id, action, detail)
      VALUES (v_grant.user_id, 'mcp.connection.revoke', jsonb_build_object('connectionId', v_grant.id, 'reason', 'code_reuse'));
    RETURN NULL;
  END IF;
  IF v_grant.code_expires_at <= now() OR v_grant.redirect_uri <> p_redirect_uri OR v_grant.code_challenge <> p_challenge THEN RETURN NULL; END IF;
  UPDATE oauth_grants SET connected_at = now() WHERE id = v_grant.id;
  RETURN oauth_issue_tokens(v_grant, p_access_hash, p_refresh_hash);
END $$;

-- 갱신 토큰은 쓸 때마다 바꾼다. 응답 유실·동시 요청을 위해 60초까지는 같은 토큰을 다시 받고, 그 뒤 재사용은 탈취로 보고 연결을 끊는다.
CREATE FUNCTION oauth_refresh(p_hash text, p_client_id uuid, p_access_hash text, p_refresh_hash text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_grant oauth_grants;
  v_used timestamptz;
BEGIN
  SELECT g.* INTO v_grant FROM oauth_grants g JOIN oauth_tokens t ON t.grant_id = g.id
    WHERE t.hash = p_hash AND t.kind = 'refresh' AND g.client_id = p_client_id FOR UPDATE OF g;
  IF NOT FOUND OR v_grant.revoked_at IS NOT NULL OR v_grant.expires_at <= now() THEN RETURN NULL; END IF;
  SELECT used_at INTO v_used FROM oauth_tokens WHERE hash = p_hash;
  IF v_used < now() - interval '60 seconds' THEN
    UPDATE oauth_grants SET revoked_at = now() WHERE id = v_grant.id;
    INSERT INTO audit_log (actor_id, action, detail)
      VALUES (v_grant.user_id, 'mcp.connection.revoke', jsonb_build_object('connectionId', v_grant.id, 'reason', 'refresh_reuse'));
    RETURN NULL;
  END IF;
  UPDATE oauth_tokens SET used_at = coalesce(used_at, now()) WHERE hash = p_hash;
  RETURN oauth_issue_tokens(v_grant, p_access_hash, p_refresh_hash);
END $$;

-- 유효한 토큰의 주인만 돌려준다. 역할·재직 상태는 호출한 쪽이 users에서 다시 확인한다.
CREATE FUNCTION oauth_token_user(p_hash text, p_kind text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_grant uuid;
  v_user uuid;
BEGIN
  SELECT g.id, g.user_id INTO v_grant, v_user FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
    WHERE t.hash = p_hash AND t.kind = p_kind AND t.expires_at > now() AND g.expires_at > now() AND g.revoked_at IS NULL;
  -- 요청마다 쓰지 않도록 마지막 사용 시각은 1분 단위로만 남긴다.
  IF v_grant IS NOT NULL AND p_kind = 'access' THEN
    UPDATE oauth_grants SET last_used_at = now() WHERE id = v_grant AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute');
  END IF;
  RETURN v_user;
END $$;

REVOKE ALL ON FUNCTION oauth_issue_tokens(oauth_grants, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION oauth_register_client(text, text[]), oauth_exchange_code(text, uuid, text, text, text, text),
  oauth_refresh(text, uuid, text, text), oauth_token_user(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION oauth_register_client(text, text[]), oauth_exchange_code(text, uuid, text, text, text, text),
  oauth_refresh(text, uuid, text, text), oauth_token_user(text, text) TO miceplans_app;
