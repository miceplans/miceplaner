-- 자료 파일의 짧은 요약(명세 F-10). worker가 변환 직후 LLM으로 만들어 저장하며, 만들지 못했으면 null이다.
-- 확장 단계 마이그레이션이라 이전 코드와 함께 동작한다. 권한은 event_files의 기존 RLS·GRANT를 그대로 따른다.
ALTER TABLE event_files ADD COLUMN summary text CHECK (summary IS NULL OR length(summary) <= 200);
