-- 행사 영상 담당(명세 F-06, 2026-12-03). 행사 상세의 '영상' 속성으로 지정한다.
-- 디자인 담당(0023)과 같이 권한은 일반 행사 멤버와 같으므로 current_event_role에서 'member'로 본다.

ALTER TABLE event_members DROP CONSTRAINT event_members_role_check;
ALTER TABLE event_members ADD CONSTRAINT event_members_role_check CHECK (role IN ('pm', 'am', 'design', 'video', 'member'));

CREATE OR REPLACE FUNCTION current_event_role(p_event_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN app_role() IN ('super_admin', 'client') THEN app_role()
    ELSE coalesce(
      (SELECT CASE WHEN m.role IN ('design', 'video') THEN 'member' ELSE m.role END FROM event_members m WHERE m.event_id = p_event_id AND m.user_id = app_user_id()),
      'staff')
  END
$$;
