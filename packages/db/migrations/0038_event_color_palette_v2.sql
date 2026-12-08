-- 행사 대표색 팔레트를 분홍·빨강·주황·노랑·보라·파랑·초록 7색으로 바꾼다(2026-12-08 결정).
-- 색이 없거나 새 팔레트 밖인 행사(삭제 포함)를 새 팔레트에서 무작위로 다시 지정한다.
-- events는 FORCE RLS라 소유자 역할도 정책을 받는다. 이 트랜잭션 안에서만 FORCE를 풀고 마지막에 다시 건다.

ALTER TABLE events NO FORCE ROW LEVEL SECURITY;

UPDATE events
SET color = (ARRAY['#e865a8', '#ec5b56', '#f08253', '#f7c85c', '#8b3bc3', '#4562be', '#66c17f'])[1 + floor(random() * 7)::int]
WHERE color IS NULL OR color NOT IN ('#e865a8', '#ec5b56', '#f08253', '#f7c85c', '#8b3bc3', '#4562be', '#66c17f');

ALTER TABLE events FORCE ROW LEVEL SECURITY;
