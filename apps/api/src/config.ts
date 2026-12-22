/** GLM Coding Plan의 Anthropic 호환 주소. `/anthropic`으로 끝나면 Anthropic Messages 방식으로 호출한다. */
const DEFAULT_LLM_BASE_URL = 'https://api.z.ai/api/anthropic';
/** 모델 평가(골든 셋) 결과에 따라 바꾼다. 평가 중에는 LLM_MODEL로 덮어쓴다. */
const DEFAULT_LLM_MODEL = 'glm-4.5-flash';

/** 운영 웹의 정식 주소. 비밀이 아니다. */
const DEFAULT_WEB_ORIGIN = 'https://miceplaner.miceplans.com';

/** 실행 환경 설정. process.env를 읽는 시점에 값을 해석해 테스트에서 globalSetup 이후 모듈을 만들 수 있게 한다. */
export const config = {
  get port(): number {
    return Number(process.env.PORT ?? 3200);
  },
  get databaseUrl(): string {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL이 필요하다 (miceplans_app 역할의 접속 문자열)');
    return url;
  },
  /** 서버리스 함수는 warm 인스턴스마다 연결 하나만 유지해 Supabase Transaction Pooler를 소진하지 않는다. */
  get databasePoolMax(): number {
    const configured = Number(process.env.DATABASE_POOL_MAX);
    if (Number.isInteger(configured) && configured > 0) return configured;
    return process.env.VERCEL ? 1 : 10;
  },
  get jwtSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (secret) return secret;
    if (process.env.NODE_ENV === 'production') throw new Error('JWT_SECRET이 필요하다 (운영 환경에서는 기본값을 쓸 수 없다)');
    return 'dev-only-insecure-secret-change-me';
  },
  /** 하이웍스 Office Token. 서버 런타임에만 둔다. 없으면 가입·로그인을 열지 않는다(503). */
  get hiworksOfficeToken(): string {
    return process.env.OFFICE_TOKEN ?? '';
  },
  /** 하이웍스 메일 도메인. 조직도의 email이 비어 있는 구성원은 `mail_id@도메인`으로 본다. */
  get hiworksMailDomain(): string {
    return process.env.HIWORKS_MAIL_DOMAIN ?? '';
  },
  get hiworksApiUrl(): string {
    return (process.env.HIWORKS_API_URL ?? 'https://api.hiworks.com').replace(/\/$/, '');
  },
  get workspaceId(): string {
    return process.env.WORKSPACE_ID ?? 'miceplans';
  },
  /** CORS·Swagger UI의 허용 출처(쉼표 구분). 운영에서는 비우면 CORS를 열지 않고, 개발에서는 웹 개발 서버(localhost:3100)만 허용한다. */
  get webOrigin(): string {
    const internal = process.env.WEB_ORIGIN ?? (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3100,http://127.0.0.1:3100');
    const client = process.env.CLIENT_PORTAL_ORIGIN ?? '';
    return [internal, client].filter(Boolean).join(',');
  },
  /** Client 포털의 DNS 접두사. 배포에서 `client.<주 도메인>`과 CLIENT_PORTAL_ORIGIN을 같은 값으로 둔다. */
  get clientPortalPrefix(): string {
    return process.env.CLIENT_PORTAL_PREFIX ?? 'client';
  },
  /** 협업 서버 내부 주소와 공유 비밀. Yjs로 편집된 문서의 본문 변경(저장·AI 승인·되돌리기)은 이 서버를 거친다. 없으면 그런 변경은 503이다. */
  get collab(): { url: string; secret: string } | null {
    const { COLLAB_INTERNAL_URL: url, COLLAB_INTERNAL_SECRET: secret } = process.env;
    return url && secret ? { url: url.replace(/\/$/, ''), secret } : null;
  },
  /** 상시 Socket.IO 서비스(apps/realtime)의 내부 주소와 공유 비밀. API는 서버리스라 소켓을 갖지 않고 이 서비스에 푸시만 보낸다. 없으면 실시간 푸시는 꺼진다. */
  get realtime(): { url: string; secret: string } | null {
    const { REALTIME_INTERNAL_URL: url, REALTIME_INTERNAL_SECRET: secret } = process.env;
    return url && secret ? { url: url.replace(/\/$/, ''), secret } : null;
  },
  /**
   * LLM 엔드포인트(GLM Coding Plan). 주소·모델은 비밀이 아니라 코드 기본값을 두고, 모델 평가 중에는 LLM_MODEL로만 바꾼다.
   * 키(LLM_API_KEY)만 서버 런타임 환경 변수로 받으며 없으면 AI 질의는 503이다.
   * GLM 사고 모드는 응답 지연이 커서 기본으로 끄고, 평가 비교용으로만 LLM_THINKING=true로 켠다.
   */
  get llm(): { baseUrl: string; apiKey: string; model: string; thinking: boolean } | null {
    const { LLM_BASE_URL, LLM_API_KEY: apiKey, LLM_MODEL, LLM_THINKING } = process.env;
    if (!apiKey) return null;
    return { baseUrl: LLM_BASE_URL || DEFAULT_LLM_BASE_URL, apiKey, model: LLM_MODEL || DEFAULT_LLM_MODEL, thinking: LLM_THINKING === 'true' };
  },
  /** 공개 인증 엔드포인트 요청 제한. 끄는 것은 테스트용이며 운영에서는 항상 켠다. */
  get rateLimitEnabled(): boolean {
    return process.env.RATE_LIMIT_DISABLED !== 'true';
  },
  /** 공개 인증 엔드포인트의 IP당 10분 한도(가입·로그인). */
  get authIpLimit(): number {
    return Number(process.env.AUTH_RATE_LIMIT_IP ?? 30);
  },
  /** 공개 인증 엔드포인트의 이메일당 10분 한도(가입·로그인). 대입 공격에 쓰는 가장 엄격한 한도다. */
  get authEmailLimit(): number {
    return Number(process.env.AUTH_RATE_LIMIT_EMAIL ?? 10);
  },
  /** Client 신청의 IP당 1시간 한도. */
  get clientApplicationIpLimit(): number {
    return Number(process.env.CLIENT_APPLICATION_RATE_LIMIT_IP ?? 5);
  },
  /** 비로그인 공개 캘린더 조회의 IP당 10분 한도. 익명 조회의 DB 부하·비용을 제한한다. */
  get publicCalendarIpLimit(): number {
    return Number(process.env.PUBLIC_CALENDAR_RATE_LIMIT_IP ?? 120);
  },
  /** 사용자당 분당 AI 질의 한도. LLM 비용을 제한한다. 카운터는 PostgreSQL(hit_rate_limit)에 두어 서버리스 인스턴스 사이에서 공유한다. */
  get aiRequestsPerMinute(): number {
    const configured = Number(process.env.AI_REQUESTS_PER_MINUTE);
    return Number.isInteger(configured) && configured > 0 ? configured : 20;
  },
  /** 외부 에이전트(MCP)의 사용자당 분당 도구 호출 한도. LLM 비용은 없고 검색·DB 부하를 묶는다. 카운터는 hit_rate_limit을 공유한다. */
  get mcpRequestsPerMinute(): number {
    const configured = Number(process.env.MCP_REQUESTS_PER_MINUTE);
    return Number.isInteger(configured) && configured > 0 ? configured : 60;
  },
  /**
   * 외부 에이전트에 알려 주는 웹 주소(OAuth 발급자, 경로 없음). 사용자는 `<이 주소>/mcp`를 붙여 넣는다.
   * 에이전트는 붙여 넣은 주소와 서버가 알려 준 주소가 같은지 검사하므로, 운영에서는 정식 웹 주소를 기본값으로 고정한다.
   * 주소가 바뀌면 MCP_PUBLIC_ORIGIN으로 덮어쓴다. 개발에서는 WEB_ORIGIN의 첫 http(s) 주소를 쓴다.
   */
  get mcpPublicOrigin(): string {
    const fallback = process.env.NODE_ENV === 'production' || process.env.VERCEL
      ? DEFAULT_WEB_ORIGIN
      : this.webOrigin.split(',').find((o) => /^https?:\/\//.test(o) && !o.includes('tauri.localhost'));
    return (process.env.MCP_PUBLIC_ORIGIN || fallback || 'http://localhost:3100').replace(/\/$/, '');
  },
  /** 에이전트 자동 등록의 IP당 1시간 한도. 여러 사용자의 요청이 에이전트 회사·웹 프록시의 같은 IP로 모이므로 넉넉히 둔다. */
  get oauthRegisterIpLimit(): number {
    return Number(process.env.OAUTH_REGISTER_RATE_LIMIT_IP ?? 200);
  },
  /**
   * AI 질의 SSE 전체 마감(ms). Vercel 함수 최대 실행 시간(60초)에 잘리기 전에 LLM 호출을 중단하고 error 이벤트로 끝낸다.
   * 호출 로그 저장 시간을 남기도록 기본값은 50초다.
   */
  get aiChatDeadlineMs(): number {
    const configured = Number(process.env.AI_CHAT_DEADLINE_MS);
    return Number.isFinite(configured) && configured > 0 ? configured : 50_000;
  },
  /** Swagger UI(`/docs`)·OpenAPI JSON(`/docs-json`) 노출 여부. ENABLE_API_DOCS가 있으면 그 값을 따르고, 없으면 운영(NODE_ENV=production 또는 Vercel)에서는 끈다. */
  get apiDocsEnabled(): boolean {
    const flag = process.env.ENABLE_API_DOCS;
    if (flag !== undefined && flag !== '') return flag === 'true';
    return process.env.NODE_ENV !== 'production' && !process.env.VERCEL;
  },
  /** BGE-M3를 서빙하는 TEI 주소. 없으면 dense 검색과 임베딩 작업을 쓰지 않는다. */
  get teiUrl(): string {
    return process.env.TEI_URL ?? '';
  },
  /** TEI `--api-key`. 운영 TEI는 CloudFront로 공개되므로 TEI_URL과 함께 둔다. */
  get teiApiKey(): string {
    return process.env.TEI_API_KEY ?? '';
  },
  /** dense 검색에서 이 코사인 거리보다 먼 청크는 관련 없는 것으로 본다. 골든 셋으로 보정할 값이라 환경 변수로 조정한다. */
  get denseMaxDistance(): number {
    return Number(process.env.DENSE_MAX_DISTANCE ?? 0.5);
  },
};
