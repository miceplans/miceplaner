-- 휴무계는 제출 즉시 승인되고 Super Admin이 반려할 수 있다 (명세 F-12, 2026-12-17 결정).
-- 제출하면 본인을 뺀 재직 중인 모든 Super Admin에게, 반려하면 신청자에게 알림을 보낸다.
-- 열·함수를 더하기만 하므로 이전 코드와 함께 동작한다(이전 코드가 만든 신청은 하루마다 별도 휴무계가 된다).

ALTER TABLE leave_requests
  -- 한 번에 제출한 휴무계의 날짜들을 묶는다. 반려는 묶음 단위, 본인 취소는 하루 단위다.
  ADD COLUMN request_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN status     text NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'rejected')),
  ADD COLUMN decided_by uuid REFERENCES users (id),
  ADD COLUMN decided_at timestamptz,
  ADD CONSTRAINT leave_requests_rejected_by CHECK (status <> 'rejected' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL));
CREATE INDEX leave_requests_request_idx ON leave_requests (request_id);

-- 반려된 날짜는 같은 형태로 다시 신청할 수 있다.
DROP INDEX leave_requests_active_uniq;
CREATE UNIQUE INDEX leave_requests_active_uniq ON leave_requests (user_id, leave_date, kind) WHERE deleted_at IS NULL AND status = 'approved';

-- 승인 상태는 reject_leave_request로만 바꾼다. 본인 행을 고칠 수 있는 UPDATE 정책으로 반려를 되돌리지 못하게 막는다.
CREATE FUNCTION leave_requests_guard_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.status, NEW.decided_by, NEW.decided_at, NEW.request_id) IS DISTINCT FROM (OLD.status, OLD.decided_by, OLD.decided_at, OLD.request_id)
     AND app_role() IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION '휴무계 승인 상태는 Super Admin만 바꿀 수 있다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER leave_requests_guard_status BEFORE UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION leave_requests_guard_status();

-- 반려된 신청은 사용 일수에서 뺀다.
CREATE OR REPLACE FUNCTION leave_requests_check_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  used   numeric;
  limit_ numeric;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR NEW.status = 'rejected' THEN RETURN NEW; END IF;
  IF NEW.kind = 'comp' THEN
    SELECT coalesce(sum(days), 0) INTO used FROM leave_requests
      WHERE user_id = NEW.user_id AND kind = 'comp' AND deleted_at IS NULL AND status = 'approved' AND id IS DISTINCT FROM NEW.id;
    SELECT count(*) INTO limit_ FROM weekend_work WHERE user_id = NEW.user_id;
  ELSE
    SELECT coalesce(sum(days), 0) INTO used FROM leave_requests
      WHERE user_id = NEW.user_id AND kind <> 'comp' AND deleted_at IS NULL AND status = 'approved' AND id IS DISTINCT FROM NEW.id
        AND extract(year FROM leave_date) = extract(year FROM NEW.leave_date);
    SELECT annual_leave_days INTO limit_ FROM users WHERE id = NEW.user_id;
  END IF;
  IF used + NEW.days > limit_ THEN
    RAISE EXCEPTION '잔여 일수가 부족하다 (사용 %, 신청 %, 한도 %)', used, NEW.days, limit_ USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('assigned', 'schedule_changed', 'due_soon', 'member_changed', 'client_application', 'pm_transferred', 'notice', 'leave_requested', 'leave_rejected'));

-- 알림 문구: '홍길동 · 연차 10.19~10.21 (3일)'.
CREATE FUNCTION leave_request_summary(p_request_id uuid) RETURNS text LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT u.name || ' · ' ||
    CASE min(l.kind) WHEN 'full' THEN '연차' WHEN 'comp' THEN '대휴' WHEN 'am-half' THEN '오전 반차' WHEN 'pm-half' THEN '오후 반차'
      WHEN 'am-quarter' THEN '오전 반반차' ELSE '오후 반반차' END || ' ' ||
    to_char(min(l.leave_date), 'MM.DD') || CASE WHEN max(l.leave_date) > min(l.leave_date) THEN '~' || to_char(max(l.leave_date), 'MM.DD') ELSE '' END ||
    ' (' || trim_scale(sum(l.days)) || '일)'
  FROM leave_requests l JOIN users u ON u.id = l.user_id
  WHERE l.request_id = p_request_id AND l.deleted_at IS NULL
  GROUP BY u.name
$$;
REVOKE ALL ON FUNCTION leave_request_summary(uuid) FROM PUBLIC;

-- 휴무계 알림은 행사가 없어 notifications_insert 정책으로 넣을 수 없으므로 정책을 넓히지 않고 이 함수로만 만든다.
-- 휴무계를 제출한 트랜잭션에서 신청자만 부를 수 있다(created_at = now()는 같은 트랜잭션에서만 참이다).
CREATE FUNCTION notify_leave_request(p_request_id uuid) RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_internal() OR NOT EXISTS (
    SELECT 1 FROM leave_requests WHERE request_id = p_request_id AND user_id = app_user_id() AND deleted_at IS NULL AND created_at = now()
  ) THEN
    RAISE EXCEPTION '휴무계 알림은 제출할 때 신청자만 만들 수 있다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  INSERT INTO notifications (recipient_id, kind, title)
    SELECT u.id, 'leave_requested', '[휴무계] ' || leave_request_summary(p_request_id) FROM users u
    WHERE u.role = 'super_admin' AND u.employment_status = 'active' AND u.id <> app_user_id()
    RETURNING recipient_id;
END $$;
REVOKE ALL ON FUNCTION notify_leave_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION notify_leave_request(uuid) TO miceplans_app;

-- 반려. 이미 반려·취소된 휴무계면 NULL, 아니면 신청자 ID를 돌려준다. 감사 로그와 신청자 알림을 함께 남긴다.
CREATE FUNCTION reject_leave_request(p_request_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid;
  v_summary text;
BEGIN
  IF app_role() IS DISTINCT FROM 'super_admin' OR app_user_id() IS NULL THEN
    RAISE EXCEPTION '휴무계 반려는 Super Admin만 할 수 있다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_summary := leave_request_summary(p_request_id);
  -- 하루마다 한 행이라 여러 행이 바뀐다.
  WITH rejected AS (
    UPDATE leave_requests SET status = 'rejected', decided_by = app_user_id(), decided_at = now()
      WHERE request_id = p_request_id AND deleted_at IS NULL AND status = 'approved' RETURNING user_id
  ) SELECT user_id INTO v_user FROM rejected LIMIT 1;
  IF v_user IS NULL THEN RETURN NULL; END IF;
  INSERT INTO audit_log (actor_id, action, detail)
    VALUES (app_user_id(), 'leave.reject', jsonb_build_object('requestId', p_request_id, 'userId', v_user, 'summary', v_summary));
  INSERT INTO notifications (recipient_id, kind, title) VALUES (v_user, 'leave_rejected', '[휴무계 반려] ' || v_summary);
  RETURN v_user;
END $$;
REVOKE ALL ON FUNCTION reject_leave_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reject_leave_request(uuid) TO miceplans_app;

-- 연차 캘린더에 누가 주말에 근무했는지 내부 직원 모두에게 보여 준다. weekend_work의 본인 전용 정책은 그대로 두고
-- 정해진 기간의 이름표(사용자·날짜)만 돌려준다. 정책을 넓히면 정책에 기대 본인 것만 읽는 기존 조회가 남의 기록까지 돌려준다.
CREATE FUNCTION weekend_work_between(p_from date, p_to date) RETURNS TABLE (user_id uuid, work_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT w.user_id, w.work_date FROM weekend_work w WHERE is_internal() AND w.work_date >= p_from AND w.work_date < p_to ORDER BY w.work_date, w.user_id
$$;
REVOKE ALL ON FUNCTION weekend_work_between(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION weekend_work_between(date, date) TO miceplans_app;

-- 반려된 신청은 신청자와 Super Admin만 본다. 다른 직원의 연차 캘린더에는 나오지 않는다.
ALTER POLICY leave_requests_select ON leave_requests
  USING (is_internal() AND deleted_at IS NULL AND (status = 'approved' OR user_id = app_user_id() OR app_role() = 'super_admin'));

-- 반려된 휴무계는 기록으로 남기고 본인이 취소(삭제)하지 못한다.
CREATE OR REPLACE FUNCTION cancel_leave_request(p_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_internal() OR app_user_id() IS NULL THEN RETURN false; END IF;
  UPDATE leave_requests SET deleted_at = now() WHERE id = p_id AND user_id = app_user_id() AND deleted_at IS NULL AND status = 'approved';
  RETURN FOUND;
END $$;
