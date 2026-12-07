-- 직원 관리에서 입사일과 연락처 정보를 관리한다. 계정 생성일(joined_at)과 입사일은 별개다.
ALTER TABLE users
  ADD COLUMN phone_number text,
  ADD COLUMN birthday text CHECK (birthday IS NULL OR birthday ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  ADD COLUMN hire_date date;

DROP FUNCTION manage_staff_account(uuid, text, text, text);
CREATE FUNCTION manage_staff_account(
  p_user_id uuid, p_role text, p_employment_status text, p_job_title text DEFAULT NULL,
  p_phone_number text DEFAULT NULL, p_birthday text DEFAULT NULL, p_hire_date date DEFAULT NULL,
  p_set_phone boolean DEFAULT false, p_set_birthday boolean DEFAULT false, p_set_hire_date boolean DEFAULT false
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_before users;
  v_role text;
  v_status text;
  v_job_title text;
  v_phone text;
  v_birthday text;
  v_hire_date date;
BEGIN
  IF app_role() <> 'super_admin' OR app_user_id() IS NULL THEN
    RAISE EXCEPTION '직원 계정 관리는 Super Admin만 할 수 있다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_before FROM users WHERE id = p_user_id AND role <> 'client' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '직원 계정을 찾을 수 없다' USING ERRCODE = 'no_data_found'; END IF;

  v_role := coalesce(p_role, v_before.role);
  v_status := coalesce(p_employment_status, v_before.employment_status);
  v_job_title := coalesce(btrim(p_job_title), v_before.job_title);
  v_phone := CASE WHEN p_set_phone THEN nullif(btrim(p_phone_number), '') ELSE v_before.phone_number END;
  v_birthday := CASE WHEN p_set_birthday THEN p_birthday ELSE v_before.birthday END;
  v_hire_date := CASE WHEN p_set_hire_date THEN p_hire_date ELSE v_before.hire_date END;
  IF v_role NOT IN ('super_admin', 'staff') OR v_status NOT IN ('active', 'departed') THEN
    RAISE EXCEPTION '직원 역할 또는 재직 상태가 올바르지 않다' USING ERRCODE = 'check_violation';
  END IF;
  IF char_length(v_job_title) > 50 OR char_length(v_phone) > 30 THEN
    RAISE EXCEPTION '직급 또는 전화번호 길이가 올바르지 않다' USING ERRCODE = 'check_violation';
  END IF;
  IF p_user_id = app_user_id() AND (v_role <> 'super_admin' OR v_status <> 'active') THEN
    RAISE EXCEPTION '자기 자신의 관리자 권한이나 재직 상태는 해제할 수 없다' USING ERRCODE = 'check_violation';
  END IF;
  IF v_before.role = 'super_admin' AND v_before.employment_status = 'active'
     AND (v_role <> 'super_admin' OR v_status <> 'active')
     AND NOT EXISTS (SELECT 1 FROM users WHERE id <> p_user_id AND role = 'super_admin' AND employment_status = 'active') THEN
    RAISE EXCEPTION '최소 한 명의 재직 중인 Super Admin이 필요하다' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE users SET role = v_role, employment_status = v_status, job_title = v_job_title,
    phone_number = v_phone, birthday = v_birthday, hire_date = v_hire_date,
    departed_at = CASE WHEN v_status = 'departed' THEN coalesce(departed_at, now()) ELSE NULL END
  WHERE id = p_user_id;
  INSERT INTO audit_log (actor_id, action, detail) VALUES (
    app_user_id(), 'staff.account.change',
    jsonb_build_object('userId', p_user_id, 'beforeRole', v_before.role, 'role', v_role,
      'beforeEmploymentStatus', v_before.employment_status, 'employmentStatus', v_status,
      'beforeJobTitle', v_before.job_title, 'jobTitle', v_job_title,
      'beforePhoneNumber', v_before.phone_number, 'phoneNumber', v_phone,
      'beforeBirthday', v_before.birthday, 'birthday', v_birthday,
      'beforeHireDate', v_before.hire_date, 'hireDate', v_hire_date)
  );
END $$;
GRANT EXECUTE ON FUNCTION manage_staff_account(uuid, text, text, text, text, text, date, boolean, boolean, boolean) TO miceplans_app;

-- 사용자가 제공한 연락망의 이메일과 정확히 일치하는 계정에 휴대폰·생일을 초기 등록한다.
UPDATE users AS u SET phone_number = source.phone_number, birthday = source.birthday
FROM (VALUES
  ('mice@miceplans.com', '010-2033-5458', '12-26'),
  ('miceplans@naver.com', '010-8778-7946', '06-21'),
  ('june@miceplans.com', '010-3112-8036', '06-04'),
  ('super144@miceplans.com', '010-4454-4530', '09-04'),
  ('byeon@miceplans.com', '010-3385-0029', '09-12'),
  ('zzihee11@miceplans.com', '010-7738-1805', '06-20'),
  ('mggy0707@miceplans.com', '010-9800-6250', '07-07'),
  ('danbi419@miceplans.com', '010-3062-8820', '04-19'),
  ('heoj1127@miceplans.com', '010-9054-6468', '01-17'),
  ('mn9553@miceplans.com', '010-3910-9553', '03-13'),
  ('yeok26@miceplans.com', '010-8663-6449', '09-26'),
  ('0214@miceplans.com', '010-9113-4216', '01-07'),
  ('sy0303@miceplans.com', '010-7450-9521', '03-03'),
  ('bijovhr@miceplans.com', '010-5318-4276', '02-08'),
  ('capt3009@miceplans.com', '010-8229-6006', '11-11'),
  ('dada@miceplans.com', '010-8280-7492', '09-09'),
  ('moonch808@miceplans.com', '010-8223-9611', '08-08'),
  ('jizero@miceplans.com', '010-2394-4952', '05-30'),
  ('hyejee@miceplans.com', '010-4125-4255', '10-05'),
  ('pny0612@miceplans.com', '010-2568-3280', '06-12'),
  ('yunseong9@miceplans.com', '010-3009-3623', '01-13'),
  ('yhj1206@miceplans.com', '010-4118-2429', '12-06'),
  ('mang1213@miceplans.com', '010-2650-1527', '12-13')
) AS source(email, phone_number, birthday)
WHERE u.email = source.email AND u.role <> 'client';
