# ADR 0001 MICEPLANNER 기술 결정

- 상태: 승인
- 결정일: 2026-10-15
- 범위: MICEPLANNER와 사내 LLM 위키의 초기 아키텍처

## 맥락

MICEPLANNER는 행사 운영 데이터와 사내 지식을 다루며, 내부 직원의 폭넓은 조회 권한과 행사 담당자 중심의 수정 권한을 동시에 보장해야 한다. 고객 포털과 AI 기능은 내부 정보를 노출하지 않아야 하고, 협업 문서와 검색은 권한 모델을 우회하지 않아야 한다.

## 결정

웹을 먼저 배포하고 Tauri는 필요할 때 같은 코드를 감싸는 선택적 셸로 도입한다. 핵심 백엔드는 Next.js 서버 기능이 아닌 NestJS API로 제공한다. 웹 AI는 읽기와 제안까지만 수행하고 모든 변경은 사람이 승인한다. 사용자가 직접 연결한 외부 에이전트는 그 사용자 권한으로 앱 API를 바로 실행한다(2026-12-22).

### 기술 구성

| 영역 | 결정 | 비고 |
| --- | --- | --- |
| 웹 UI | Next.js와 TypeScript | 정적 export, 웹 우선 배포 |
| 데스크톱 | Tauri 2 | 네이티브 알림·파일 드롭 필요 시 도입. 웹 정적 export를 웹뷰에 로드 |
| UI | Tailwind CSS, Radix, TanStack Query, Zustand, React Hook Form, Zod | 웹과 포털의 공용 UI |
| 업무 API | NestJS | REST와 OpenAPI |
| 웹 API 클라이언트 | orval + TanStack Query | `apps/api`가 내보낸 `openapi.json`(`pnpm api:spec`)에서 fetch 클라이언트와 Query 훅을 생성한다. 토큰·401·오류 메시지는 `apps/web/src/lib/api/http.ts` 한곳에서 처리하고, SSE(`/ai/chat`)는 스트림이라 직접 구현한다. 생성 결과(`apps/web/src/lib/api/generated`)와 `openapi.json`은 커밋한다. |
| 웹 클라이언트 상태 | Zustand | 서버 데이터는 TanStack Query에만 두고 Zustand에 복사하지 않는다. 화면 사이에 공유하거나 브라우저에 보존하는 상태는 `packages/ui/src/persisted-store.ts`(`persist` 기반)로 만든 스토어에 두고, 한 컴포넌트 안의 상태는 `useState`를 쓴다. 저장 키와 값 형식은 기존 사용자 데이터와 호환되게 유지한다. 세션 토큰, 서버 이전용 일회성 마이그레이션, 위키 협업 문서(Hocuspocus로 교체 예정)는 대상이 아니다. |
| 일반 실시간 | Socket.IO (`apps/realtime`, AWS EC2 상시 서비스) | 행사·태스크·일정·알림 갱신. 서버리스 API가 아니라 별도 단일 프로세스가 연결·방 상태를 가진다. API는 내부 HTTP(`POST /internal/emit`, 공유 비밀)로 푸시만 보낸다. |
| AI 스트리밍 | SSE | 토큰 단위 응답 |
| 협업 편집 | TipTap, Yjs, Hocuspocus | 본문 동시 편집·커서·접속자 |
| 주 저장소 | PostgreSQL, pgvector | RLS로 권한 강제 |
| 작업 큐 | pg-boss | Redis는 확장 조건 충족 시 도입 |
| 파일 | AWS S3 (`ap-northeast-2`, 비공개 버킷) | worker·협업 서버와 같은 AWS 계정·`infra/` 스택에서 관리하고, EC2는 인스턴스 역할로 접근해 키가 없다. 고정비가 없고 코드는 S3 SDK를 그대로 쓰므로 `S3_ENDPOINT`만 바꿔 R2 등으로 이전 가능 |
| 임베딩 | BGE-M3 dense, TEI (`cpu-arm64-1.9`, 전용 EC2 `t4g.medium`) | 공용 호스트(`t4g.micro`, 1GB)에는 모델(2.5~3GB)이 올라가지 않아 따로 둔다(2026-11-24 결정, 월 약 $30). 위키·파일 원문이 AWS 밖 업체로 나가지 않게 사용량 과금 외부 API 대신 자체 서빙을 택했다 |
| 검색 | PostgreSQL FTS, `pg_trgm`, pgvector | 애플리케이션에서 결과 병합 |
| LLM | GLM | OpenAI 호환 어댑터 뒤에 배치 |
| 내부 인증 | 이메일·비밀번호(scrypt) + 하이웍스 조직도 구성원 검증 | Google OIDC는 철회(2026-11-03). 하이웍스 OAuth는 신규 발급이 중단되어 쓰지 않는다. 메일 소유 확인이 없어 자유 가입 선점 위험을 감수한다. Client는 `client.` 포털에서 회사명·이름·이메일·비밀번호로 신청하고 Super Admin 승인 뒤 로그인한다. |
| 관측 | Sentry와 OpenTelemetry | AI 호출 로그 별도 저장. 런타임 상태는 `/health`로도 확인 |

### 배포

내부 웹은 설치형 PWA로도 제공한다(2026-12-21 결정). 정적 export에 `manifest.json`·아이콘·최소 서비스 워커(`public/sw.js`)를 넣고, Android·Chrome은 `beforeinstallprompt` 버튼으로, iOS는 공유 → 홈 화면에 추가 안내로 설치한다. 오프라인 캐싱은 두지 않는다(권한이 필요한 내부 데이터와 배포 일관성을 캐시로 보장할 이득보다 위험이 크다). 별도 캐시 서버·CDN 변경은 없고 기존 Vercel 정적 산출물만 쓴다. Tauri 셸은 설치 앱이므로, Client 포털은 외부 고객용이므로 PWA 등록·설치 UI를 적용하지 않는다.

일반 HTTP API는 Vercel Node Function으로 요청 시에만 실행한다. API 함수는 `tsup`으로 workspace 코드를 단일 ESM 번들로 만들고, Vercel 함수 진입점은 그 산출물만 불러온다. ESM 전용 `jose`와 동적 `require`를 사용하는 `pg`는 번들 밖에 두어 Node 런타임이 직접 해석한다. Vercel의 `Other` 프리셋이 요구하는 `public` 출력 디렉터리는 빌드 때 `index.html`을 만들어 비어 있지 않게 하며, 모든 HTTP 메서드와 중첩 경로는 Vercel `routes` 규칙으로 catch-all 함수 파일에 직접 보낸다. API 번들은 정적 산출물이 아니라 함수에만 포함한다. 이는 워크스페이스 TypeScript 소스의 확장자 없는 ESM import를 Vercel 런타임이 개별적으로 해석하는 문제를 피한다. Socket.IO·협업·worker처럼 지속 연결 또는 상시 폴링이 필요한 프로세스는 Vercel 함수에 두지 않는다(API 모듈은 `RealtimeModule`로 소켓을 열지 않고 `RealtimeClient`로 푸시만 보낸다). 실시간 서버·협업 서버·worker는 AWS EC2 한 대(`infra/`의 CDK 스택 `MiceplansBackend`, t4g.micro)에서 Docker로 함께 실행한다. CloudFront가 HTTPS·WSS를 맡고(도메인·ALB 없음) 보안 그룹은 CloudFront 원본 접두사 목록만 허용한다. 비밀은 SSM Parameter Store `/miceplans/prod/*`에 두고, GitHub Actions(OIDC)가 ECR 이미지를 올린 뒤 SSM Run Command로 배포한다. 둘 이상 운영하려면 Socket.IO 어댑터(Redis 등)가 필요하므로 그 전까지 단일 머신을 유지한다. 서버리스 함수는 응답 뒤 곧 멈추므로 API 핸들러가 응답 뒤 진행 중인 푸시를 끝까지 기다린다.

릴리스는 `.github/workflows/release.yml` 하나로 `DB 마이그레이션 → API(Vercel CLI)·worker·collab·realtime 배포 → health check` 순서를 보장한다. 운영 스키마·API·AWS 서비스를 바꾸는 워크플로는 이것 하나뿐이며(별도 마이그레이션·Fly 배포 워크플로는 두지 않는다), 마이그레이션 job은 GitHub `production` Environment의 보호 규칙을 거친다. 마이그레이션이 실패·취소되면 앱은 배포하지 않고, Vercel Git 자동 배포는 `apps/api/vercel.json`의 `git.deploymentEnabled=false`로 꺼 마이그레이션보다 먼저 배포되지 않게 한다. 이전 코드와 새 스키마가 함께 동작하도록 마이그레이션은 추가만 하는 확장 단계로 먼저 적용하고, 삭제 같은 축소는 앱 배포 뒤 다음 릴리스에서 한다. 필요한 설정: 시크릿 `SUPABASE_MIGRATION_URL`·`SUPABASE_CA_CERT`·`VERCEL_TOKEN`·`VERCEL_ORG_ID`·`VERCEL_PROJECT_ID`, 변수 `API_HEALTH_URL`·`COLLAB_HEALTH_URL`·`REALTIME_HEALTH_URL`·`AWS_DEPLOY_ROLE_ARN`·`AWS_INSTANCE_ID`.

공개 인증 엔드포인트(가입·로그인·Client 로그인·Client 신청)는 비밀번호 해싱·하이웍스 조회 전에 IP와 이메일 기준으로 요청 수를 제한한다. 별도 캐시 없이 PostgreSQL 고정 창 카운터(`rate_limits`, SECURITY DEFINER 함수 `hit_rate_limit`)를 서버리스 인스턴스가 공유하며, 키는 해시로만 저장한다. 기본 한도는 IP당 30회·이메일당 10회(10분), Client 신청은 IP당 5회(1시간)이고 초과하면 429다. IP는 Vercel이 덮어쓰는 `x-vercel-forwarded-for`·`x-real-ip`만 믿는다. 인프라 차원의 방어는 Vercel WAF를 추가로 둘 수 있다. 사용자당 AI 질의 한도도 같은 함수로 센다(인스턴스 메모리 카운터는 서버리스에서 효과가 없다). `hit_rate_limit`은 `search_path = pg_catalog, pg_temp`로 고정하고 테이블을 스키마와 함께 불러 임시 테이블로 가로챌 수 없게 한다(0018).

DB 연결은 항상 서버 인증서를 검증하는 TLS를 쓴다. Supabase 풀러 인증서는 Supabase 자체 루트 CA로 서명되므로 `DATABASE_CA_CERT`(PEM)를 받아 `ssl: { ca, rejectUnauthorized: true }`로 검증하며, 이때 pg가 연결 문자열의 `sslmode`로 `ssl` 객체를 덮어쓰지 않도록 연결 문자열의 SSL 파라미터를 지운다(`packages/db`의 `pgConnectionConfig`, 앱 Pool과 pg-boss 공용). 운영에서 CA도 `sslmode=require`·`verify-full`도 없으면 평문 접속을 막기 위해 시작하지 않는다. 검증을 끄는 설정(`no-verify`)은 허용하지 않는다. 운영 API는 Swagger UI·OpenAPI JSON을 공개하지 않는다(`ENABLE_API_DOCS=true`일 때만).

예상 못한 서버 오류(500)는 일반 메시지와 요청 ID만 응답하고, 오류 이름·메시지·스택은 서버 로그에만 남긴다(Sentry 연동 시 같은 요청 ID로 연결). 협업 서버와 worker는 실시간 서버와 같은 EC2 한 대(t4g.micro)의 컨테이너로 항상 켜 두며, worker는 pg-boss 큐를 계속 감시한다. 추가 머신 비용 없이 한 대의 고정비만 감수하는 대신 Redis 같은 별도 큐 인프라 없이 PostgreSQL 폴링으로 작업을 가져오며, 작업량이 적어지면 주기 실행으로의 전환을 명세 6절에서 검토한다.

API의 `/health`는 PostgreSQL, pg-boss, 업로드 원본 저장소, 협업 서버를 모두 읽기 전용으로 점검하며, 하나라도 실패하면 503을 반환한다. worker는 같은 방식으로 PostgreSQL·pg-boss·저장소를 점검하는 HTTP `/health`를 연다. EC2 compose에는 아직 주기 health check가 없고 `restart: always`로 프로세스 종료만 복구하며, 릴리스 워크플로가 배포 직후 collab·realtime의 health URL을 확인한다. health 응답에는 비밀·접속 문자열·원본 오류를 넣지 않는다. Sentry DSN과 OTLP exporter endpoint·인증은 아직 배포 비밀로 확정되지 않았으므로, 해당 값을 정하기 전에는 외부로 오류/trace를 전송하지 않으며 health check와 표준 오류 로그를 최소 운영 신호로 사용한다.

Vercel 함수 리전은 Supabase DB(`ap-northeast-2`)와 같은 서울(`icn1`)로 고정한다. API·web 각 `vercel.json`의 `regions`로 지정하며, 기본값(`iad1`)을 쓰면 요청당 여러 번의 DB 왕복이 대륙 간 지연으로 누적된다.

공유 데이터베이스는 기존 Supabase PostgreSQL을 사용한다. 서버리스 API는 Supabase Transaction Pooler에 연결하고 warm 함수 인스턴스당 DB 연결 수를 1개로 제한한다. 마이그레이션은 함수가 아닌 배포 전 전용 연결로 실행한다.

DB 스키마 변경은 Drizzle Kit custom SQL migration으로 커밋하고, `main` 병합 시 GitHub Actions가 `SUPABASE_MIGRATION_URL`(마이그레이션 소유자 직접 연결)로 적용한다. 운영 DB에 대한 Drizzle `push` 자동 실행은 RLS·권한 함수·감사 트리거를 예기치 않게 변경할 수 있어 사용하지 않는다.

Vercel 함수의 요청·응답 본문은 4.5MB로 제한되므로 파일 업로드(자료 파일·Excel 가져오기) 상한은 multipart 오버헤드 여유를 둔 4MB(`MAX_FILE_BYTES`)로 확정한다. 현재 구조(API가 multipart를 받아 저장소에 올리고, 다운로드도 API가 읽어 전달하며 서명 URL을 브라우저에 주지 않음)를 유지하며, gzip으로 저장된 원본도 API가 푼 뒤 4MB 이하라 응답 상한을 넘지 않는다. 상한 초과는 API가 한국어 413으로 거부하고 웹이 보내기 전에 막는다. 4MB 초과 파일은 직접 업로드 경로 등 별도 방법이 필요하며 요구가 확인될 때 결정한다(명세 6절). 이는 권한 검증과 PostgreSQL RLS 원칙을 변경하지 않는다. (2026-12-17) 요구가 확인돼 청크 업로드를 결정했다: 브라우저가 4MB 조각으로 세션 인증을 유지한 API를 경유해 올리고(`POST /events/:eventId/files/uploads` 시작 → `PUT /files/uploads/part` 조각 → `POST /files/uploads/complete` 완성, 중단은 `DELETE /files/uploads`), 서버가 조각을 모아 저장한다. 저장소 서명 URL을 브라우저에 주지 않는 원칙은 그대로 유지한다. 상한은 50MB(`MAX_LARGE_FILE_BYTES`, worker가 원본 전체를 메모리로 파싱하는 t4g.micro를 감안)이고, 4MB 초과 원본은 범위 다운로드(`Range`, 한 번에 4MB)가 가능해야 하므로 gzip 없이 저장한다. 조각은 `events/.parts/` 접두사에 임시 저장하고 완성·중단 때 지우며, 잔재는 버킷 수명 주기로 하루 뒤 만료한다. 엑셀 일괄 가져오기 상한은 4MB를 유지한다.

### 시스템 경계

```text
Internal Web / Client Portal / optional Tauri
                 │ REST, SSE          │ Socket.IO
                 ▼                    ▼
              NestJS API ──push──▶ Realtime (Socket.IO)
                 │
                 ├──────────── PostgreSQL with RLS and pgvector
                 │                         ▲
                 │                         │ context-bound access
                 ▼                         │
       Hocuspocus collaboration ───────────┤
                 │                         │
                 └──── pg-boss worker ─────┘
                              │
                              ├── AWS S3 (업로드 원본)
                              └── TEI embedding service
```

Client 포털은 API만 호출한다. 협업 서버는 Client 연결을 받지 않는다. API, 협업 서버, worker는 모두 무제한 DB 역할 없이 같은 RLS 원칙을 적용한다.

### 임베딩 서빙

TEI(BGE-M3)는 `infra/`의 전용 EC2(`EmbedHost`, 기본 `t4g.medium`, Amazon Linux 2023 arm64)에서 systemd 서비스로 상시 실행한다. 이미지는 다이제스트, 모델은 리비전으로 고정하며 모델을 바꾸면 기존 벡터와 호환되지 않으므로 전체 백필이 필요하다. 질의 임베딩은 Vercel API가, 문서 임베딩은 worker가 하므로 같은 CloudFront 배포(HTTPS 전용)로 열고, 보안 그룹은 CloudFront 원본 접두사 목록의 8080만 허용한다. 공개 주소이므로 TEI `--api-key`를 쓰며 키는 SSM SecureString `TEI_API_KEY`(인스턴스 역할은 이 키 하나만 읽는다)와 Vercel API 환경 변수에만 둔다. 주소 `TEI_URL`은 스택이 SSM에 등록한다. CPU라 800자 청크 하나에 2~4초가 걸리므로(2026-11-24 실측, 질의 임베딩은 서버 기준 50~200ms) worker는 요청당 4개씩 보내고 TEI는 `--max-batch-tokens 4096`으로 띄운다(기본값은 워밍업에서 메모리 부족으로 죽는다). 상주 메모리가 약 3.5GB로 여유가 적어, 문서가 늘어 지연·메모리가 문제가 되면 `t4g.large`로 올린다. 질의 임베딩은 3초, 문서 임베딩은 55초에서 끊으며 실패하면 검색은 lexical로, 임베딩 작업은 pg-boss 재시도로 넘어간다. GPU·자동 확장은 문서량이나 지연이 문제가 될 때 다시 검토한다.

### 저장과 실시간

- 행사·공유 업무 데이터의 기준 저장소는 PostgreSQL이다. 행사 상세의 스케줄·할 일·제작물·캘린더 일정 블록도 공유 업무 데이터이므로 브라우저 저장에서 PostgreSQL로 옮겼다(2026-11-24). 새 서버 구성요소 없이 기존 API·DB에 테이블과 엔드포인트만 더했다. 외부 협력사 목록도 같은 이유로 PostgreSQL에 둔다(2026-11-25). 개인 Todo는 서버 비용과 의존성을 줄이기 위해 사용자 컴퓨터의 로컬 저장소를 기준으로 하는 local-first 데이터이며, 초기 범위에서는 서버에 동기화하지 않는다.
- 위키 본문은 Yjs 원본을 기준으로 저장하며 Markdown은 검색과 AI 읽기용 파생본이다.
- Yjs 데이터는 update log, snapshot, `wiki_revision`으로 분리한다. update log는 스냅샷 이후 정리하고, 사용자 명시적 이력·제안 승인·발행·되돌리기 때만 revision을 생성한다.
- Socket.IO는 업무 객체 갱신을 알리고 클라이언트는 쿼리 캐시를 무효화한다. Yjs는 위키 본문에만 사용한다. AI 응답만 SSE로 보낸다.
- 1단계 협업 서버는 단일 ECS task로 운영한다. 배포 중 연결 단절은 허용하며 클라이언트는 재접속 후 동기화한다. Presence는 일시 상태이므로 복구하지 않는다.

### 권한과 보안

- 앱 코드와 PostgreSQL RLS를 모두 적용한다.
- 모든 서비스는 `BYPASSRLS`가 없는 역할로 접속한다.
- 요청 또는 작업 단위 트랜잭션에서 `SET LOCAL`로 `workspace_id`, 사용자, 역할 컨텍스트를 설정한다.
- worker와 협업 서버도 처리 대상의 워크스페이스와 주체를 명시한다.
- 협업 연결은 JWT와 문서 space 권한을 검증하고, 권한 회수 시 읽기 전용 전환 또는 연결 종료를 수행한다.
- Client는 별도 주체 모델로 관리하고, 공개 전용 뷰 또는 모델에서 배정 및 공개 여부를 직접 필터한다. 공개 뷰의 소유자 권한 실행이 RLS를 우회할 수 있으므로 뷰 내부 조건은 필수다.
- Tauri 도입 시 capabilities·permissions를 최소 권한으로 선언하고, 허용한 Tauri command만 노출한다. 원격 URL 로드는 허용 목록으로 제한하고 CSP를 적용한다. 토큰 등 로컬 비밀은 OS keychain에 저장하며 DB·LLM·S3 자격 증명은 두지 않는다. Rust 코드는 셸 기능(트레이, 알림, 파일 드롭, 딥링크, 자동 업데이트)으로 제한하고 업무 규칙은 두지 않는다.
- `apps/desktop`은 7단계 Tauri 2 셸이다. `apps/web`의 정적 export(`out`)만 WebView로 제공하며 Rust command·파일 시스템·셸·업데이터 권한은 WebView에 노출하지 않는다. 개발 CSP는 로컬 API(`localhost:3200`)만 `connect-src`로 허용한다. 배포 빌드(`pnpm build:desktop`)는 `NEXT_PUBLIC_API_URL`(필수, HTTPS)과 `NEXT_PUBLIC_COLLAB_URL`(선택, WSS)의 origin만 허용하는 CSP를 생성하며, 이 변수가 없으면 빌드를 실패시킨다. API의 `WEB_ORIGIN`에는 `tauri://localhost,http://tauri.localhost`를 포함한다.
- Windows 설치본은 macOS에서 교차 빌드하지 않고 GitHub Actions Windows 러너에서 생성한다. `.github/workflows/desktop-windows.yml`은 수동 실행 또는 릴리스 워크플로 호출에 따라 x64·ARM64·x86(32비트)의 MSI와 NSIS 설치 파일을 workflow artifact로 제공한다. `desktop-macos.yml`은 Apple Silicon만 빌드한다. 실행 전 저장소 Variables에 `DESKTOP_API_URL`(필수)과 `DESKTOP_COLLAB_URL`(선택)을 설정한다.
- [데스크톱 브리지](../muse-bridge.md)(2026-12-15, 2026-12-22 개편)는 기존 NestJS 함수와 PostgreSQL RLS를 재사용한다. 서버는 기다리지 않고 바로 답하며, 앱이 평소 15초, 명령 처리 뒤 1분 동안 2초 간격으로 짧게 확인한다. 30초 롱폴링은 기기마다 함수 하나를 하루 종일 붙잡아 메모리 시간 비용이 커서 버렸다. 유휴 기기당 분당 4회 짧은 함수 호출과 조회가 든다. Rust가 HTTPS 아웃바운드 통신과 키체인, 트레이를 맡는다. 기기 토큰은 웹뷰가 등록 응답으로 받아 곧바로 Rust에 넘기며 화면·저장소에 남기지 않는다(웹뷰는 이미 더 넓은 웹 세션을 갖고 있어 위험이 늘지 않는다). 웹 세션, MCP 연결 토큰, 기기 토큰은 경로별로 분리한다. 기기 요청은 withContext가 `app.bridge_device`를 설정하며, 명령 가져가기·결과 기록·접속 시각 갱신은 RLS와 트리거로 그 기기에만 허용한다.
- 데스크톱 자동 업데이트는 `tauri-plugin-updater`를 Rust에서만 사용한다. 배포 빌드 앱은 시작 시 GitHub의 latest Release에 있는 `latest.json`을 확인하고, 새 버전이 있으면 네이티브 대화상자로 묻고 동의한 경우에만 설치 후 재시작한다. 업데이트 파일은 Tauri 업데이터 키(minisign)로 서명하고 공개키는 `tauri.conf.json`에 둔다. 개인키는 저장소 Secrets `TAURI_SIGNING_PRIVATE_KEY`와 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`에만 둔다. 키를 잃으면 이미 설치된 앱에 업데이트를 보낼 수 없으므로 별도로 백업한다. 업데이트 파일은 public 저장소의 GitHub Releases로 배포해 별도 서버 비용을 두지 않는다. `desktop-v<버전>` 태그를 push하면 `.github/workflows/desktop-release.yml`이 태그와 `tauri.conf.json` 버전이 같은지 확인하고, 두 OS를 빌드해 Release와 `latest.json`을 만든다. Release에는 사람이 받을 설치 파일(macOS Apple Silicon `.dmg`, Windows x64·ARM64·x86(32비트) NSIS `-setup.exe`)과 업데이터용 파일(`latest.json`, `updater-*`)만 올린다. 서명(`.sig`)은 `latest.json`에 포함하므로 따로 올리지 않고, Windows MSI와 Intel Mac은 배포하지 않는다. 당분간 Apple Developer 서명·공증과 Windows 코드 서명은 하지 않으므로 처음 설치할 때 OS 경고가 뜰 수 있다. 단, macOS 앱 번들은 ad-hoc 서명(`signingIdentity: "-"`)한다. 번들 서명이 없으면 내려받은 앱이 "손상됨"으로 차단되어 열 수 없기 때문이다. 사용자가 늘거나 경고가 문제가 되면 Apple Developer 서명·공증을 다시 검토한다.

### 검색과 AI

한국어 검색은 서버 비용을 우선해 형태소 분석기를 두지 않는다. 색인은 `simple` tsvector, 질의는 조사 제거 후 어간 접두 일치와 `pg_trgm`이며, WASM Kiwi(`kiwi-nlp`)는 상시 메모리 700~900MB라 API·worker에 상주시키기 어렵다고 판단해 배제했다. 골든 셋이 기준 미달이면 worker 한정 Kiwi 또는 별도 검색 엔진을 재검토한다. 임베딩 서빙(TEI)과 pgvector는 2026-11-24 운영에서 켜기로 결정했다(아래 '임베딩 서빙').

협업 서버(`apps/collaboration`)는 연결마다 세션 토큰을 검증하고 사용자의 RLS 컨텍스트로 DB에 접근한다. Yjs는 문서당 병합된 스냅샷 하나를 PostgreSQL(`wiki_ydoc`)에 저장해 별도 저장소를 두지 않는다. API가 협업 서버로 본문 변경(AI 승인·되돌리기)을 요청하는 내부 경로는 공유 비밀로 보호하며 네트워크에서도 내부로 제한한다.

검색은 먼저 RLS 기반 권한 필터를 적용하고, 행사·고객사·문서 유형·최신성 조건을 적용한 후 FTS와 `pg_trgm`, dense 검색 결과를 병합·재정렬한다. 모든 AI 답변은 출처를 제공한다.

업로드 파일은 worker가 Markdown으로 변환해 `event_docs`와 `knowledge_chunks`로 들어가므로 위키와 같은 RLS를 따른다. 원본은 S3에 두고 API가 대신 전달한다. dense 임베딩 열은 pgvector가 있는 서버에서만 만들며, 없거나 `TEI_URL`이 없으면 검색은 lexical만 쓴다. pg-boss 스키마는 배포 때 소유자 역할로 만들고 앱·worker 역할에는 DDL 권한을 주지 않는다. 자세한 동작과 미확정 항목(원본 보존 기간, 거리 임계값)은 기능 명세 F-10과 6절에 있다.

AI 도구는 읽기와 proposal 생성으로 제한하며 사용자의 RLS 컨텍스트에서 실행된다. 사람 이름은 LLM 전송 직전에 요청별 `<PERSON_001>` 토큰으로 가리고, SSE 출력에서만 메모리 대응표로 복원한다. 예산은 AI 경계의 비가역 차단 대상이라 도구 출력·프롬프트·호출 로그에 포함하지 않는다. 승인 반영은 승인자 권한으로 서버가 한 PostgreSQL 트랜잭션에서 수행한다. AI 위키 승인은 API가 Yjs 원본과 Markdown 파생본, 색인, revision, proposal 결정, 감사 로그를 함께 저장하고, 커밋 뒤 협업 서버는 열린 연결에 상태만 전파한다. 이 순서는 별도 협업 서버 DB 트랜잭션과 API 트랜잭션을 하나의 분산 트랜잭션처럼 취급하지 않게 한다. 변경은 승인 뒤 서버 API가 실행하고 감사 로그에 남긴다. GLM의 도구 호출 품질은 20~30개 골든 셋으로 초기 2주 안에 평가한다. LLM 어댑터는 모델 교체를 가능하게 유지한다.

### 레포지터리 구조

초기 모노레포는 `apps/web`, `apps/api`, `packages/db`, `packages/contracts`, `packages/domain`, `packages/ui`, `packages/config`과 루트 설정을 먼저 만든다. `portal`, `collaboration`, `worker`, `editor-schema`, `knowledge`, `ai`는 기능 단계에 맞춰 추가한다.

```text
apps/
  web/             internal web, static export
  desktop/         optional Tauri 2 shell for internal web
  portal/          Client portal, portal contracts and ui only
  api/             NestJS API, authorization, search, agent
  realtime/        Socket.IO server (always-on, AWS EC2)
  collaboration/   Hocuspocus server
  worker/          pg-boss jobs
packages/
  db/              Drizzle schema, migrations, RLS policies, context helpers
  contracts/       Zod HTTP, socket, agent-tool, portal contracts
  domain/          pure domain and authorization rules
  editor-schema/   shared editor nodes, Yjs and Markdown helpers
  knowledge/       parse, chunk, embed, search
  ai/              LLM adapter, tools, prompts, evals
  ui/              shared design system
  config/          shared TypeScript and lint configuration
```

앱은 패키지만 import하고 다른 앱을 import하지 않는다. 포털은 `contracts/portal`과 `ui`만 사용한다. DB 클라이언트는 repository 외부에서 직접 import하지 않으며 `withContext()` 안에서만 접근한다. 이 경계는 ESLint boundaries 또는 dependency-cruiser로 CI에서 검증한다.

## 결과

이 결정은 RLS를 중심으로 권한을 한 곳에서 강제하고, Redis와 별도 벡터 DB 없이 초기 운영 복잡도를 낮춘다. 반면 정적 export 경로의 SPA fallback 또는 쿼리 기반 라우팅, PostgreSQL 중심 검색의 한국어 품질, 단일 협업 task의 짧은 배포 중단, Tauri의 OS별 웹뷰 차이를 운영 제약으로 받아들인다.

## 대안과 선택 이유

| 결정 | 선택 이유 | 배제한 대안 |
| --- | --- | --- |
| 웹 우선과 선택적 Tauri | Client 포털은 웹이 필요하고, 필요 시 같은 웹 코드를 가벼운 셸로 감싸 네이티브 기능을 추가 가능 | 데스크톱 우선, Electron |
| NestJS | 모듈, DI, OpenAPI가 팀 확장에 유리 | Hono |
| PostgreSQL 단일 저장소 | 정형 데이터, 위키, 벡터의 권한 정책을 한 번만 관리 | 별도 벡터 DB |
| pg-boss | Redis 없이 PostgreSQL 위에서 작업 큐 운영 | BullMQ |
| Yjs와 Hocuspocus | 동시 편집과 presence를 제공 | 소프트 락, 외부 협업 SaaS |
| Yjs 원본과 Markdown 파생본 | 서식 손실 없는 편집 원본과 검색 친화 파생본을 분리 | Markdown 원본 저장 |
| 제안만 하는 AI | 행사 운영의 잘못된 자동 변경 비용을 제한 | 자동 실행 AI |
| 외부 에이전트용 MCP를 API 안의 상태 없는 `POST /mcp`로 직접 구현 (2026-12-14) | 기존 서버리스 API 함수에 붙어 월 고정비가 없고, 세션 저장소·SSE 연결 없이 요청 한 번으로 끝난다. 도구만 제공하므로 처리할 메서드가 4개뿐이라 SDK 없이 Zod 계약으로 충분하며 함수 번들·콜드 스타트가 늘지 않는다. 도구 구현·RLS·비식별화를 웹 AI 질의와 공유한다 | 별도 상시 MCP 서버, `@modelcontextprotocol/sdk`(express·hono 등 의존성 포함), 세션형 Streamable HTTP |
| 외부 에이전트 인증을 API 안의 OAuth(동적 등록 + PKCE, 불투명 토큰)로 직접 구현 (2026-12-21) | 주소만 붙여 넣고 로그인하면 연결돼 관리자가 키를 나눠 줄 필요가 없다. 기존 API 함수와 PostgreSQL만 써서 월 고정비가 없고, 토큰을 매번 DB에서 확인해 끊으면 바로 막힌다. 요청마다 짧은 조회가 한 번 늘어난다 | 관리자 CLI 키(사람마다 발급·재배포 필요), 외부 인증 서비스(월 비용·사용자 이중 관리), JWT 접근 토큰(즉시 폐기 불가) |
| 외부 에이전트에 앱 API 전체를 바로 실행하는 도구로 제공 (2026-12-22, 사용자 결정) | 사람이 할 수 있는 일을 모두 맡기려면 제안·승인으로는 손이 한 번 더 간다. 도구를 openapi.json에서 만들고 같은 API를 사용자 권한으로 다시 불러, 권한·RLS·version 충돌·감사 로그를 새로 만들지 않고 그대로 쓴다. 대신 프롬프트 주입 등으로 에이전트가 잘못 실행한 변경은 사람이 직접 되돌려야 하며, 호출 기록(`ai_calls`)으로 추적한다 | 모든 변경을 제안·승인으로 유지, 되돌리기 어려운 작업만 승인, 도구를 손으로 하나씩 작성 |
| AWS S3 | 상시 프로세스(worker 등)를 이미 AWS EC2에서 운영하므로 같은 계정·CDK 스택에서 권한(인스턴스 역할·버킷 정책)을 관리하고, 월 고정비 없이 사용량(저장 GB·요청·전송)만 과금된다. 4MB 이하 원본은 gzip으로 저장해 용량·전송 비용이 작고, 4MB 초과는 청크 업로드로 사용량 과금만 쓴다 | Supabase Storage(별도 S3 접근 키 관리, Pro 플랜 의존), Cloudflare R2(전송 비용이 커지면 재검토) |
| 행사 없는 할 일을 별도 표 `general_tasks`로 저장 (2026-12-17) | `event_items`는 `event_id` 필수를 전제로 RLS(`can_edit_event`)·계층·version·하위 삭제가 짜여 있어, 비워 두면 모든 정책에 예외가 생긴다. 별도 표는 만든 사람·담당자 기준의 짧은 정책으로 끝나고, 웹이 두 목록을 합쳐 보여 준다 | `event_items.event_id`를 null 허용, 숨은 가상 행사에 저장 |
| 휴무계 반려를 승인 큐 없이 상태값과 SECURITY DEFINER 함수로 처리 (2026-12-17) | 기본이 승인이라 대기 상태·예약 작업이 필요 없다. 반려는 여러 날짜 행·알림·감사 로그를 한 번에 바꾸므로 `reject_leave_request` 안에서 역할을 검사하고, 일반 UPDATE로는 상태를 바꿀 수 없게 트리거로 막는다. 앱 역할에 `BYPASSRLS`를 주지 않는다 | 신청 시 대기 상태로 두고 건별 승인, 별도 결재 서비스 |

## 재검토 조건

| 항목 | 조건 |
| --- | --- |
| Redis | 협업 서버를 두 개 이상 운영하거나 동시 접속이 증가할 때 |
| 검색 구성 | 골든 셋에서 한국어 검색 품질이 기준 미달일 때 |
| LLM | 초기 2주 평가에서 GLM 도구 호출 품질이 기준 미달일 때 |
| Client 인증 | 고객사 SSO 요구가 생길 때 |
| 전사 문서 space | 행사 외 문서 space 추가 직전 |
| Tauri | 네이티브 알림 또는 파일 드롭 요구가 확인될 때. 위키 에디터가 OS 웹뷰(WebKit·WebView2)에서 정상 동작하는지 도입 전 검증 |
