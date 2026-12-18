import { z } from 'zod';
import { ROLES } from '@miceplans/domain';
import { isoDateTime, uuid } from './common';

export {
  DOWNLOAD_RANGE_BYTES, FILE_CHUNK_TOO_LARGE_MESSAGE, FILE_TOO_LARGE_MESSAGE, FILE_UPLOAD_CHUNK_BYTES, LARGE_FILE_TOO_LARGE_MESSAGE,
  MAX_FILE_BYTES, MAX_FILE_MB, MAX_LARGE_FILE_BYTES, MAX_LARGE_FILE_MB,
} from './limits';

export const fileStatus = z.enum(['pending', 'ready', 'failed']);

/** 업로드 파일 메타데이터. 변환이 끝나면 docId가 생기고 그 문서가 검색·출처의 단위가 된다 (명세 F-10). */
export const fileDto = z.object({
  id: uuid,
  eventId: uuid,
  docId: uuid.nullable(),
  itemId: uuid.nullable(),
  name: z.string(),
  mime: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  status: fileStatus,
  error: z.string().nullable(),
  uploadedBy: uuid,
  createdAt: isoDateTime,
  /** LLM이 만든 한두 문장 요약(최대 200자). LLM이 꺼져 있거나 실패했으면 null이고 웹은 preview를 대신 보여 준다. */
  summary: z.string().nullable(),
  /** 변환 문서의 첫 부분(최대 300자, Markdown 그대로). 변환 전이거나 변환 문서를 볼 수 없으면 null이다. */
  preview: z.string().nullable(),
});
export type FileDto = z.infer<typeof fileDto>;

/** 파일 목록 조회 필터. itemId로 특정 항목의 첨부만 볼 수 있다 (명세 F-04 첨부). */
export const listFilesQuery = z.object({ itemId: uuid.optional() });
export type ListFilesQuery = z.infer<typeof listFilesQuery>;

/** 업로드 부가 필드. 바이너리는 multipart의 file 필드고 이 스키마는 나머지 텍스트 필드를 검증한다. */
export const uploadFileFields = z.object({ itemId: uuid.nullable().optional() });
export type UploadFileFields = z.infer<typeof uploadFileFields>;

/** 첨부 대상 항목 이동. null이면 행사 루트 첨부로 옮긴다. 같은 행사의 항목이어야 한다. */
export const moveFileBody = z.object({ itemId: uuid.nullable() });
export type MoveFileBody = z.infer<typeof moveFileBody>;

// ── 4MB 초과 청크 업로드 ───────────────────────────────────────────────────
// Vercel 본문 상한(4.5MB) 때문에 한 요청에 4MB를 넘길 수 없어, 브라우저가 조각으로 쪼개 세션 인증을 유지한
// API 경유로 올리고 서버가 저장소에 조립해 저장한다. 저장소 자격 증명과 서명 URL은 브라우저에 주지 않는다(명세 F-10, 2026-12-17 확정).

/** 업로드 시작. sizeBytes는 원본 파일의 정확한 크기다(완성 때 조각 합계와 맞아야 한다). */
export const startFileUploadBody = z.object({
  name: z.string().min(1).max(200),
  sizeBytes: z.number().int().positive(),
  mime: z.string().max(100).optional(),
  itemId: uuid.nullable().optional(),
});
export type StartFileUploadBody = z.infer<typeof startFileUploadBody>;

/** 업로드 시작 응답. uploadToken은 서버가 서명한 일회 용도 아닌 진행 토큰이며 저장소 자격 증명이 아니다. */
export const startFileUploadResult = z.object({
  uploadToken: z.string(),
  chunkSizeBytes: z.number().int(),
  maxFileBytes: z.number().int(),
});
export type StartFileUploadResult = z.infer<typeof startFileUploadResult>;

/** 조각 업로드 쿼리. part는 1부터 시작하는 조각 번호다. */
export const fileUploadPartQuery = z.object({
  token: z.string().min(1),
  part: z.coerce.number().int().min(1),
});
export type FileUploadPartQuery = z.infer<typeof fileUploadPartQuery>;

/** 업로드 중단·완료에 쓰는 토큰 쿼리. */
export const fileUploadTokenQuery = z.object({ token: z.string().min(1) });
export type FileUploadTokenQuery = z.infer<typeof fileUploadTokenQuery>;

/** 업로드 완성. 서버가 조각을 모아 원본을 저장하고 event_files를 만들며 변환 작업을 넣는다. */
export const completeFileUploadBody = z.object({ uploadToken: z.string().min(1) });
export type CompleteFileUploadBody = z.infer<typeof completeFileUploadBody>;

export const fileUploadPartResult = z.object({ receivedBytes: z.number().int() });
export type FileUploadPartResult = z.infer<typeof fileUploadPartResult>;

// ── 작업 큐(pg-boss) 입력 ─────────────────────────────────────────────────
// 작업 입력에는 처리 대상과 함께 워크스페이스·실행 주체를 담아 worker가 같은 RLS 원칙으로 실행하게 한다 (ADR 0001).

export const jobContext = z.object({ workspaceId: z.string().min(1), userId: uuid, role: z.enum(ROLES) });
export type JobContext = z.infer<typeof jobContext>;

export const JOB_PARSE_FILE = 'parse-file';
export const JOB_EMBED_DOC = 'embed-doc';

export const parseFileJob = z.object({ fileId: uuid, ctx: jobContext });
export type ParseFileJob = z.infer<typeof parseFileJob>;

export const embedDocJob = z.object({ docId: uuid, ctx: jobContext });
export type EmbedDocJob = z.infer<typeof embedDocJob>;
