-- 행사 없는 할 일(제안서 등)과 할 일 취소 사유 (명세 F-03, 2026-12-17 결정).
-- event_items는 모든 행이 행사에 속하고 권한도 행사 기준이라, 행사 없는 할 일은 별도 표에 둔다.

-- 취소 사유는 API 계약이 필수로 강제한다. 배포 중 이전 코드와 이미 취소된 행이 있어 여기서는 CHECK로 막지 않는다.
ALTER TABLE event_items ADD COLUMN cancel_reason text NOT NULL DEFAULT '' CHECK (char_length(cancel_reason) <= 500);

CREATE TABLE general_tasks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  status        text NOT NULL DEFAULT '할 일' CHECK (status IN ('할 일', '진행 중', '검토 대기', '보류', '취소', '완료')),
  cancel_reason text NOT NULL DEFAULT '' CHECK (char_length(cancel_reason) <= 500),
  due_on        date,
  assignee_id   uuid REFERENCES users (id),
  version       integer NOT NULL DEFAULT 1,
  created_by    uuid NOT NULL REFERENCES users (id),
  completed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  CHECK (status <> '취소' OR btrim(cancel_reason) <> '')
);
CREATE INDEX general_tasks_active_idx ON general_tasks (created_at) WHERE deleted_at IS NULL;

-- 만든 사람과 Super Admin은 모두 고치고, 담당자는 상태만 바꾼다. 완료는 담당자(없으면 만든 사람)와 Super Admin만 한다 (명세 3.1과 같은 규칙).
CREATE FUNCTION general_tasks_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.assignee_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id)
     AND NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.assignee_id AND role <> 'client' AND employment_status = 'active') THEN
    RAISE EXCEPTION '담당자는 재직 중인 내부 직원이어야 한다' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.created_by <> OLD.created_by THEN
      RAISE EXCEPTION '할 일을 만든 사람은 바꿀 수 없다' USING ERRCODE = 'check_violation';
    END IF;
    IF app_role() IS DISTINCT FROM 'super_admin' THEN
      IF OLD.created_by IS DISTINCT FROM app_user_id()
         AND (NEW.title, NEW.due_on, NEW.assignee_id, NEW.deleted_at) IS DISTINCT FROM (OLD.title, OLD.due_on, OLD.assignee_id, OLD.deleted_at) THEN
        RAISE EXCEPTION '할 일 수정은 만든 사람만 할 수 있다' USING ERRCODE = 'insufficient_privilege';
      END IF;
      IF NEW.status = '완료' AND OLD.status <> '완료' AND coalesce(OLD.assignee_id, OLD.created_by) IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION '완료 처리는 담당자만 할 수 있다' USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;
    NEW.updated_at := now();
  END IF;
  IF NEW.status <> '취소' THEN NEW.cancel_reason := ''; END IF;
  IF NEW.status = '완료' THEN NEW.completed_at := coalesce(NEW.completed_at, now()); ELSE NEW.completed_at := NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER general_tasks_guard BEFORE INSERT OR UPDATE ON general_tasks FOR EACH ROW EXECUTE FUNCTION general_tasks_guard();

ALTER TABLE general_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE general_tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY general_tasks_select ON general_tasks FOR SELECT USING (is_internal() AND deleted_at IS NULL);
CREATE POLICY general_tasks_insert ON general_tasks FOR INSERT WITH CHECK (is_internal() AND deleted_at IS NULL AND created_by = app_user_id());
CREATE POLICY general_tasks_update ON general_tasks FOR UPDATE
  USING (is_internal() AND deleted_at IS NULL AND (app_role() = 'super_admin' OR created_by = app_user_id() OR assignee_id = app_user_id()))
  WITH CHECK (is_internal());
GRANT SELECT, INSERT, UPDATE ON general_tasks TO miceplans_app;

CREATE FUNCTION soft_delete_general_task(p_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_internal() OR app_user_id() IS NULL THEN RETURN false; END IF;
  UPDATE general_tasks SET deleted_at = now()
    WHERE id = p_id AND deleted_at IS NULL AND (app_role() = 'super_admin' OR created_by = app_user_id());
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION soft_delete_general_task(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION soft_delete_general_task(uuid) TO miceplans_app;

-- 행사가 없어 notifications_insert 정책으로 넣을 수 없는 담당자 알림. 만든 사람·Super Admin이 지금 담당자에게만 보낼 수 있다.
CREATE FUNCTION notify_general_task(p_id uuid, p_kind text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_assignee uuid;
  v_title text;
BEGIN
  IF p_kind NOT IN ('assigned', 'schedule_changed') THEN RAISE EXCEPTION '알림 종류가 올바르지 않다' USING ERRCODE = 'check_violation'; END IF;
  SELECT assignee_id, title INTO v_assignee, v_title FROM general_tasks
    WHERE id = p_id AND deleted_at IS NULL AND is_internal() AND (app_role() = 'super_admin' OR created_by = app_user_id());
  IF v_assignee IS NULL OR v_assignee = app_user_id() THEN RETURN NULL; END IF;
  INSERT INTO notifications (recipient_id, kind, title) VALUES (v_assignee, p_kind, v_title);
  RETURN v_assignee;
END $$;
REVOKE ALL ON FUNCTION notify_general_task(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION notify_general_task(uuid, text) TO miceplans_app;
