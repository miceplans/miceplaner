-- 원본 저장 방식(명세 F-10, 2026-12-17 청크 업로드 추가). true면 gzip으로 압축 저장, false면 압축 없이 저장(대용량·범위 다운로드 대상).
-- 기존 행은 모두 압축 경로로 저장됐으므로 true다. 확장 단계 마이그레이션이라 이전 코드와 함께 동작한다. 권한은 event_files의 기존 RLS·GRANT를 그대로 따른다.
ALTER TABLE event_files ADD COLUMN storage_compressed boolean NOT NULL DEFAULT true;
