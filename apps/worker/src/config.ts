/** 실행 환경 설정. process.env를 읽는 시점에 해석한다. 비밀(DB·S3·임베딩 서버)은 서버 런타임에만 둔다. */
/**
 * CPU TEI(t4g.medium)는 800자 청크 하나에 약 2~4초가 걸린다(2026-11-24 실측: 270자 8개 15초, 32개 61초).
 * 요청당 4개로 보내 CloudFront 원본 제한(60초) 안에 끝내고, 멈춘 요청만 끊어 pg-boss가 다시 시도한다.
 */
export const EMBED_BATCH = 4;
export const EMBED_TIMEOUT_MS = 55_000;
/** 요약 한 건의 상한. 넘기면 요약 없이 넘어간다(파일 변환은 이미 끝났다). */
export const SUMMARY_TIMEOUT_MS = 30_000;

export const config = {
  get databaseUrl(): string {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL이 필요하다 (miceplans_app 역할의 접속 문자열)');
    return url;
  },
  /** API와 같은 워크스페이스 ID. 백필처럼 작업 입력 없이 실행할 때 RLS 컨텍스트에 쓴다. */
  get workspaceId(): string {
    return process.env.WORKSPACE_ID ?? 'miceplans';
  },
  /** BGE-M3를 서빙하는 TEI 주소. 없으면 임베딩 작업은 건너뛰고 검색은 lexical만 쓴다. */
  get teiUrl(): string {
    return process.env.TEI_URL ?? '';
  },
  /** TEI `--api-key`. 운영 TEI는 CloudFront로 공개되므로 TEI_URL과 함께 둔다. */
  get teiApiKey(): string {
    return process.env.TEI_API_KEY ?? '';
  },
  /**
   * 자료 파일 요약용 LLM. API와 같은 엔드포인트·모델 기본값을 쓰고 키(LLM_API_KEY)만 환경 변수로 받는다.
   * 키가 없으면 요약을 만들지 않고 웹은 변환 문서 앞부분 미리보기를 보여 준다.
   */
  get llm(): { baseUrl: string; apiKey: string; model: string } | null {
    const { LLM_BASE_URL, LLM_API_KEY: apiKey, LLM_MODEL } = process.env;
    if (!apiKey) return null;
    return { baseUrl: LLM_BASE_URL || 'https://api.z.ai/api/anthropic', apiKey, model: LLM_MODEL || 'glm-4.5-flash' };
  },
};
