/**
 * 업로드 파일 하나의 크기 상한(바이트). API는 이 값을 넘는 요청을 413으로 거부하고, 웹은 볼 수 있는 상한 안내와 함께 별도의 청크 경로로 본다.
 * Vercel 함수의 요청·응답 본문 상한(4.5MB)에 multipart 오버헤드 여유를 둔 값이다 (ADR 0001, 명세 F-10).
 * zod 등 런타임 의존성이 없어 웹 번들에서도 가볍게 가져다 쓴다.
 */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

/** 사용자 안내 문구에 쓰는 MB 단위 상한. */
export const MAX_FILE_MB = MAX_FILE_BYTES / 1024 / 1024;

/** 한 번에 받는(다운로드 범위 요청의) 바이트 상한. Vercel 응답 상한(4.5MB) 안에 들어야 한다. */
export const DOWNLOAD_RANGE_BYTES = MAX_FILE_BYTES;

/**
 * 청크 업로드(4MB 초과 파일)에서 브라우저가 한 번에 복내는 조각 크기. 단순 본문이라 multipart보다
 * 오버헤드가 작지만, Vercel 본문 상한(4.5MB) 여유를 같은 값으로 둔다.
 */
export const FILE_UPLOAD_CHUNK_BYTES = MAX_FILE_BYTES;

/**
 * 청크 업로드로 받는 파일의 총 상한(바이트, 2026-12-17 확정, 명세 F-10·6절).
 * worker(t4g.micro)가 원본 전체를 메모리에 올려 파싱하므로 원본 크기를 이 값으로 묶는다.
 */
export const MAX_LARGE_FILE_BYTES = 50 * 1024 * 1024;

/** 사용자 안내 문구에 쓰는 MB 단위 대용량 상한. */
export const MAX_LARGE_FILE_MB = MAX_LARGE_FILE_BYTES / 1024 / 1024;

/** 상한 초과 안내 문구. API의 413 응답과 웹의 사전 검사가 같은 문구를 쓴다. */
export const FILE_TOO_LARGE_MESSAGE = `[413] 파일은 ${MAX_FILE_MB}MB를 넘을 수 없습니다.`;

/** 대용량(청크 업로드) 상한 초과 안내 문구. */
export const LARGE_FILE_TOO_LARGE_MESSAGE = `[413] 파일은 ${MAX_LARGE_FILE_MB}MB를 넘을 수 없습니다.`;

/** 청크 조각 크기 위반 안내 문구. */
export const FILE_CHUNK_TOO_LARGE_MESSAGE = `[413] 조각은 ${MAX_FILE_MB}MB를 넘을 수 없습니다.`;
