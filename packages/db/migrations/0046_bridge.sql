-- 데스크톱 브리지 (명세 F-11, 2026-12-22): 외부 에이전트가 직원 본인의 데스크톱 앱에 명령을 맡기고 결과를 읽는다.
-- 기기는 데스크톱 앱에서 로그인한 직원이 스스로 등록하고, 기기 토큰은 SHA-256 해시로만 저장한다.
-- 앱은 짧은 요청으로 명령을 가져간다(상시 연결 없음). 명령은 허용 목록(ping)만 받는다.

CREATE TABLE bridge_devices (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id),
  name       text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz,
  revoked_at timestamptz
);
CREATE INDEX bridge_devices_owner ON bridge_devices (owner_id) WHERE revoked_at IS NULL;

CREATE TABLE bridge_jobs (
  id         uuid PRIMARY KEY,
  device_id  uuid NOT NULL REFERENCES bridge_devices (id),
  owner_id   uuid NOT NULL REFERENCES users (id),
  command    text NOT NULL CHECK (command IN ('ping')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
  claimed_at timestamptz,
  result     jsonb
);
CREATE INDEX bridge_jobs_pending ON bridge_jobs (device_id, created_at) WHERE claimed_at IS NULL;
CREATE INDEX bridge_jobs_latest ON bridge_jobs (device_id, claimed_at DESC) WHERE result IS NOT NULL;

ALTER TABLE bridge_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_devices FORCE ROW LEVEL SECURITY;
ALTER TABLE bridge_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_jobs FORCE ROW LEVEL SECURITY;

-- 기기 요청은 withContext가 app.bridge_device에 그 기기 id를 넣는다. 다른 요청에서는 비어 있다.
CREATE FUNCTION app_bridge_device() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.bridge_device', true), '')::uuid $$;

-- 기기는 본인 것만 보고, 등록하고, 끊는다. 최고 관리자도 남의 기기는 다룰 수 없다.
CREATE POLICY bridge_devices_select ON bridge_devices FOR SELECT USING (is_internal() AND owner_id = app_user_id());
CREATE POLICY bridge_devices_insert ON bridge_devices FOR INSERT WITH CHECK (is_internal() AND owner_id = app_user_id() AND revoked_at IS NULL);
CREATE POLICY bridge_devices_update ON bridge_devices FOR UPDATE USING (is_internal() AND owner_id = app_user_id()) WITH CHECK (owner_id = app_user_id());
GRANT SELECT (id, owner_id, name, created_at, last_seen, revoked_at), INSERT (owner_id, name, token_hash), UPDATE (last_seen, revoked_at) ON bridge_devices TO miceplans_app;

-- 끊은 기기는 되살리거나 다시 쓸 수 없다. 마지막 접속 시각은 그 기기의 요청만 바꾼다.
CREATE FUNCTION bridge_devices_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'revoked device' USING ERRCODE = '42501'; END IF;
  IF NEW.last_seen IS DISTINCT FROM OLD.last_seen AND app_bridge_device() IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'only the device updates last_seen' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bridge_devices_guard BEFORE UPDATE ON bridge_devices FOR EACH ROW EXECUTE FUNCTION bridge_devices_guard();

-- 명령은 본인의 살아 있는 기기에만 맡긴다. 가져가기·결과 기록은 그 기기의 요청만 한다.
CREATE POLICY bridge_jobs_select ON bridge_jobs FOR SELECT USING (is_internal() AND owner_id = app_user_id());
CREATE POLICY bridge_jobs_insert ON bridge_jobs FOR INSERT WITH CHECK (
  is_internal() AND owner_id = app_user_id()
  AND EXISTS (SELECT 1 FROM bridge_devices d WHERE d.id = device_id AND d.owner_id = app_user_id() AND d.revoked_at IS NULL)
);
CREATE POLICY bridge_jobs_update ON bridge_jobs FOR UPDATE USING (is_internal() AND owner_id = app_user_id() AND device_id = app_bridge_device());
GRANT SELECT, INSERT (id, device_id, owner_id, command), UPDATE (claimed_at, result) ON bridge_jobs TO miceplans_app;

-- 기기 토큰의 주인. 로그인 세션이 없는 요청이라 해시를 아는 호출만 처리하는 고정 입력 함수로 찾는다.
CREATE FUNCTION bridge_device_by_token(p_hash text) RETURNS TABLE (device_id uuid, owner_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id, owner_id FROM bridge_devices WHERE token_hash = p_hash AND revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION bridge_device_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bridge_device_by_token(text) TO miceplans_app;
