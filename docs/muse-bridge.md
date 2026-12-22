# 데스크톱 브리지

외부 에이전트(Muse 등)가 직원 본인의 MICEPLANNER 데스크톱 앱에 명령을 맡기고 결과를 읽는 기능이다. 명세 F-11과 ADR의 데스크톱 브리지 항목을 따른다.

## 연결

1. 직원이 에이전트에 `https://miceplaner.miceplans.com/mcp`를 붙여 넣고 로그인해 허용한다. 연결 절차는 명세 F-11의 OAuth 항목을 따른다.
2. 같은 직원이 데스크톱 앱에서 로그인하면 앱이 스스로 기기를 등록한다. 관리자 발급, 서버 환경 변수, 재배포는 필요 없다.
   - 웹 화면이 `POST /bridge/devices`(웹 세션)로 기기 id와 토큰(`mice_device_` + 256비트 난수)을 받아, 바로 Rust 명령 `bridge_register`로 넘긴다. 토큰은 화면과 브라우저 저장소에 남기지 않는다.
   - Rust는 토큰을 OS 키체인(서비스 `com.miceplans.desktop.bridge`, 계정 = API 주소)에 둔다. 서버에는 SHA-256 해시만 저장한다.
   - API 주소가 https가 아닌 개발 빌드에서는 브리지를 켜지 않고 등록도 하지 않는다.
3. 기기 목록과 끊기는 `/connections`의 `내 데스크톱 앱`에서 한다. 끊으면 앱은 다음 확인에서 401을 받고 키체인의 토큰을 지운다. 그 앱을 다시 실행하면 새 기기로 등록된다.

## 도구

| 도구 | 설명 |
| --- | --- |
| `list_devices` | 내 기기 목록. `online`은 최근 45초 안에 앱이 접속했는지다. |
| `ping_device` | 기기에 앱 버전·OS 확인을 맡기고 `jobId`를 돌려준다. 같은 `commandId`로 다시 부르면 새로 만들지 않는다. |
| `get_device_status` | 기기 연결 상태와 마지막 앱 정보, `jobId`를 주면 그 작업의 상태(`queued`·`running`·`completed`·`expired`)와 결과. |

명령은 허용 목록(`ping`)만 받는다. 앱은 모르는 명령이나 필드가 더 붙은 명령을 실행하지 않는다.

## 앱과 서버의 주고받기

- 앱은 기기 토큰으로 `GET /v1/commands/next`를 부른다. 서버는 기다리지 않고 바로 답한다. 명령이 없으면 204, 있으면 200과 `{"id":"<UUID>","command":"ping"}`이다. 이 요청이 접속 시각을 남긴다.
- 앱은 평소 15초마다, 명령을 처리한 뒤 1분 동안은 2초마다 확인한다. 네트워크·서버 오류면 1·2·4·8·16·32·60초 간격으로 다시 시도한다.
- 결과는 `POST /v1/commands/{id}/result`에 `{"app_version":"0.1.10","os":"macos"}`로 보낸다. 기록되면 204, 이미 끝났거나 만료됐으면 409이며 어느 쪽이든 다시 보내지 않는다. 같은 결과를 다시 보내면 204다.
- 작업은 만든 지 5분이 지나면 만료된다. 앱이 꺼져 있으면 `ping_device`가 그 사실을 함께 알려 준다.
- 창을 닫아도 앱은 트레이에 남아 명령을 받는다. 트레이 메뉴에서 다시 열거나 종료한다.

## 권한

- 기기와 작업은 주인만 보고 다룬다. 최고 관리자도 남의 기기는 볼 수 없다.
- 명령 가져가기, 결과 기록, 접속 시각 갱신은 그 기기의 토큰으로 들어온 요청만 한다(`app.bridge_device`, RLS와 트리거).
- 기기 토큰은 기기 API에만 쓸 수 있고, 웹 세션과 에이전트 연결 토큰으로는 기기 API를 쓸 수 없다.
- 기기 등록은 에이전트 도구로 주지 않는다. 에이전트가 기기 토큰을 받지 않게 하기 위해서다.

## 검증

- `pnpm --filter @miceplans/db test bridge.spec`: 실제 PostgreSQL에서 RLS, 중복 인계, 결과 한 번 기록, 끊은 기기를 검사한다.
- `pnpm --filter @miceplans/api test mcp.spec`: 등록 → `ping_device` → 앱 API → `get_device_status` → 끊기까지 HTTP로 검사한다.
- `BRIDGE_RUST_TEST=1 pnpm --filter @miceplans/api test bridge-rust.spec`: macOS에서 임시 인증서로 연 HTTPS API와 Rust 수신 루프가 OS 키체인을 거쳐 왕복하는지 본다. 키체인에는 별도 테스트 서비스 이름으로 잠깐 쓰고 지운다.
- `cargo run --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --example tray_smoke`: 실제 트레이 생성, 창 닫기 후 숨김, 다시 열기를 검사한다.
