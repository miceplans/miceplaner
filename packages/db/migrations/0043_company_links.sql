-- 회사 바로가기 (명세 F-15, 2026-12-17 결정). 내부 직원 전원이 보고 Super Admin만 고친다. Client는 접근할 수 없다.
CREATE TABLE company_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category   text NOT NULL CHECK (char_length(btrim(category)) BETWEEN 1 AND 40),
  label      text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 60),
  -- 빈 문자열은 '주소 미등록'이다.
  url        text NOT NULL DEFAULT '' CHECK (char_length(url) <= 2000 AND (url = '' OR url ~* '^https?://')),
  updated_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

ALTER TABLE company_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_links FORCE ROW LEVEL SECURITY;
CREATE POLICY company_links_select ON company_links FOR SELECT USING (is_internal() AND deleted_at IS NULL);
CREATE POLICY company_links_insert ON company_links FOR INSERT WITH CHECK (app_role() = 'super_admin' AND deleted_at IS NULL AND updated_by = app_user_id());
CREATE POLICY company_links_update ON company_links FOR UPDATE
  USING (app_role() = 'super_admin' AND deleted_at IS NULL) WITH CHECK (app_role() = 'super_admin' AND updated_by = app_user_id());
GRANT SELECT, INSERT, UPDATE ON company_links TO miceplans_app;

CREATE FUNCTION soft_delete_company_link(p_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_label text;
BEGIN
  IF app_role() IS DISTINCT FROM 'super_admin' OR app_user_id() IS NULL THEN RETURN false; END IF;
  UPDATE company_links SET deleted_at = now(), updated_by = app_user_id() WHERE id = p_id AND deleted_at IS NULL RETURNING label INTO v_label;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO audit_log (actor_id, action, detail) VALUES (app_user_id(), 'company_link.delete', jsonb_build_object('linkId', p_id, 'label', v_label));
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION soft_delete_company_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION soft_delete_company_link(uuid) TO miceplans_app;

-- 실제 주소는 Super Admin이 바로가기 화면에서 넣는다.
INSERT INTO company_links (category, label) VALUES
  ('회사 채널', '홈페이지'), ('회사 채널', '블로그'), ('회사 채널', '인스타그램'), ('회사 채널', '페이스북'), ('회사 채널', '유튜브'), ('업무 자료', '공유폴더');
