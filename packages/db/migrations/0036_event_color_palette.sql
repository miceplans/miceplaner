-- 행사 대표색 팔레트를 자주·빨강·주황·호박·겨자 5색으로 바꾼다(2026-12-04 결정).
-- 대표색은 생성 시 자동 지정만 하고 사용자가 고르는 화면이 없으므로, 색이 없거나 팔레트 밖인 행사(삭제 포함)를 새 팔레트에서 무작위로 다시 지정한다.
-- events는 FORCE RLS라 소유자 역할도 정책을 받는다. 이 트랜잭션 안에서만 FORCE를 풀고 마지막에 다시 건다.

ALTER TABLE events NO FORCE ROW LEVEL SECURITY;

UPDATE events
SET color = (ARRAY['#9f4676', '#a43f3d', '#a65a39', '#a9793c', '#ac8c3e'])[1 + floor(random() * 5)::int]
WHERE color IS NULL OR color NOT IN ('#9f4676', '#a43f3d', '#a65a39', '#a9793c', '#ac8c3e');

ALTER TABLE events FORCE ROW LEVEL SECURITY;
