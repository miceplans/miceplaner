-- PM은 내부 직원 누구나 바꿀 수 있다 (기능 명세 F-02, 2026-12-03 결정).
-- 행사 멤버가 아닌 직원도 바꿀 수 있어야 하므로 event_members RLS(PM·AM만 수정)를 넓히지 않고
-- 이 함수 하나로만 PM 변경을 허용한다. 새 PM 지정(멤버가 아니면 추가), 기존 PM의 일반 멤버 전환,
-- 감사 로그, 알림을 한 트랜잭션으로 처리한다. 최소 한 명 PM 트리거와 내부 직원 트리거는 그대로 적용된다.
-- 반환값은 일반 멤버로 바뀐 기존 PM들의 ID다 (실시간 알림용).

CREATE FUNCTION change_event_pm(p_event_id uuid, p_user_id uuid) RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_title text;
  v_prev  uuid[];
BEGIN
  IF NOT is_internal() OR app_user_id() IS NULL THEN
    RAISE EXCEPTION 'PM 변경은 내부 직원만 할 수 있다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT name INTO v_title FROM events WHERE id = p_event_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION '행사를 찾을 수 없다' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id AND role <> 'client' AND employment_status = 'active') THEN
    RAISE EXCEPTION 'PM은 재직 중인 내부 직원만 될 수 있다' USING ERRCODE = 'check_violation';
  END IF;

  SELECT coalesce(array_agg(user_id), '{}') INTO v_prev
    FROM event_members WHERE event_id = p_event_id AND role = 'pm' AND user_id <> p_user_id;
  -- 이미 유일한 PM이면 바꿀 것이 없다.
  IF cardinality(v_prev) = 0 AND EXISTS (SELECT 1 FROM event_members WHERE event_id = p_event_id AND user_id = p_user_id AND role = 'pm') THEN
    RETURN;
  END IF;

  INSERT INTO event_members (event_id, user_id, role) VALUES (p_event_id, p_user_id, 'pm')
    ON CONFLICT (event_id, user_id) DO UPDATE SET role = 'pm';
  UPDATE event_members SET role = 'member' WHERE event_id = p_event_id AND user_id = ANY (v_prev);

  INSERT INTO audit_log (event_id, actor_id, action, detail)
    VALUES (p_event_id, app_user_id(), 'member.pm.change', jsonb_build_object('fromUserIds', to_jsonb(v_prev), 'toUserId', p_user_id));
  INSERT INTO notifications (recipient_id, event_id, kind, title)
    VALUES (p_user_id, p_event_id, 'pm_transferred', v_title || '에서 PM을 넘겨받았습니다');
  INSERT INTO notifications (recipient_id, event_id, kind, title)
    SELECT prev, p_event_id, 'pm_transferred', v_title || '에서 PM이 바뀌었습니다' FROM unnest(v_prev) AS prev;

  RETURN QUERY SELECT unnest(v_prev);
END $$;
REVOKE ALL ON FUNCTION change_event_pm(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION change_event_pm(uuid, uuid) TO miceplans_app;
