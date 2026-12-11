-- 공지를 올리면 받는 사람마다 알림을 만든다 (명세 F-06·F-13, 2026-12-11 결정).
-- 수신: 전체 공지는 재직 중인 내부 직원 전원, 행사 공지는 그 행사 멤버와 Super Admin. 올린 사람은 뺀다.

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('assigned', 'schedule_changed', 'due_soon', 'member_changed', 'client_application', 'pm_transferred', 'notice'));

-- 전체 공지 알림은 event_id가 없어 notifications_insert 정책으로 넣을 수 없으므로 정책을 넓히지 않고 이 함수로만 만든다.
-- 공지를 만든 트랜잭션에서 작성자만 부를 수 있다(created_at = now()는 같은 트랜잭션에서만 참이다).
-- 반환값은 알림을 받은 사용자 ID다 (실시간 알림용).
CREATE FUNCTION notify_notice(p_notice_id uuid) RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event uuid;
  v_title text;
BEGIN
  SELECT n.event_id, '[공지] ' || coalesce(e.name || ' · ', '') || n.title INTO v_event, v_title
    FROM notices n LEFT JOIN events e ON e.id = n.event_id
    WHERE n.id = p_notice_id AND n.deleted_at IS NULL AND n.created_by = app_user_id() AND n.created_at = now();
  IF NOT FOUND OR NOT is_internal() THEN
    RAISE EXCEPTION '공지 알림은 공지를 올릴 때 작성자만 만들 수 있다' USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  INSERT INTO notifications (recipient_id, event_id, kind, title)
    SELECT u.id, v_event, 'notice', v_title FROM users u
    WHERE u.role <> 'client' AND u.employment_status = 'active' AND u.id <> app_user_id()
      AND (v_event IS NULL OR u.role = 'super_admin'
           OR EXISTS (SELECT 1 FROM event_members m WHERE m.event_id = v_event AND m.user_id = u.id))
    RETURNING recipient_id;
END $$;
REVOKE ALL ON FUNCTION notify_notice(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION notify_notice(uuid) TO miceplans_app;
