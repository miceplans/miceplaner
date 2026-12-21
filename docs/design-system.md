# MICEPLANNER 디자인 시스템

기준일: 2026-10-15 · 출처: Figma 「마이스플래너」 전체 화면 분석

토큰의 단일 출처는 [`packages/ui/src/design-system.css`](../packages/ui/src/design-system.css)(Tailwind CSS v4 `@theme`)와 [`packages/ui/src/tokens.ts`](../packages/ui/src/tokens.ts)다. 이 문서는 토큰의 의미와 사용 규칙을 정의한다. 새 컴포넌트는 임의값(`bg-[#ff3939]`) 대신 토큰 유틸리티(`bg-brand`)를 사용한다. 기존 화면의 임의값도 2026-10-15 기준으로 모두 토큰으로 전환했다(색상·폰트 크기·반경·그림자·폰트 패밀리).

## 1. 색상

### 텍스트(전경)

| 토큰 | 값 | 용도 | 사용 빈도 |
| --- | --- | --- | --- |
| `text-fg` | `#17171c` | primary 텍스트 | 매우 높음(193회) |
| `text-fg-secondary` | `#6e6e79` | secondary 텍스트 · 비활성 내비 · 취소 버튼 라벨 | 최다(210회) |
| `text-fg-tertiary` | `#9c9ca6` | tertiary · 타임스탬프 | 높음(73회) |
| `text-fg-muted` | `#9aa1b5` | 흐린 메타 텍스트 | 중간 |
| `text-fg-disabled` | `#8b95a1` | placeholder · 비활성 | 중간 |
| `text-fg-strong` | `#000000` | 로고 · 최강조 | 낮음 |
| `text-fg-inverse` | `#ffffff` | 브랜드색·사진 위 텍스트 | 높음 |

### 브랜드

| 토큰 | 값 | 용도 |
| --- | --- | --- |
| `bg-brand` / `text-brand` | `#ff3939` | primary 버튼, 숫자 뱃지, 강조 도트, User Bubble |
| `bg-brand-tint` | `#fff2f3` | 브랜드 연한 배경(기본 아바타, 칩) |
| `bg-brand-pink` | `#f567a5` | 워크스페이스 도트, 그라디언트 중간색 |
| `bg-brand-soft` · `bg-brand-pink-strong` · `bg-brand-deep` | `#ff6161` · `#f65aab` · `#c93a7b` | 배리언트(히어로 카드 등) |
| `.bg-brand-gradient` | 181° `#ff3939 → #f567a5 → #f5a967(72%)` | AI 로고, 히어로 카드 |

미니 아바타 팔레트(16px, 흰색 1.5px 테두리, Bold 이니셜): `#ffaf20` `#f567a5` `#4a8cff` `#2ebd85` → `avatarPalette`(tokens.ts)

행사 대표색 팔레트(행사 점·캘린더 막대, 흰색 글자): `#e865a8` `#ec5b56` `#f08253` `#f7c85c` `#8b3bc3` `#4562be` `#66c17f` → `EVENT_COLOR_PALETTE`(`apps/web/src/lib/event-color.ts`, DB `event-repository.ts`와 같은 값)

### 표면(배경)·보더

| 토큰 | 값 | 용도 |
| --- | --- | --- |
| `bg-surface` | `#ffffff` | 카드 · 페이지 기본 |
| `bg-surface-sunken` | `#fafafb` | 페이지 배경(알림함) |
| `bg-surface-sidebar` | `#fbfbfb` | 사이드바(240px) |
| `bg-surface-subtle` · `bg-surface-muted` | `#fcfcfd` · `#f7f9fc` | 카드 대비 · 연한 패널 |
| `bg-surface-cell` | `#edf1f7` | 테이블 셀 |
| `bg-surface-chip` | `#efeff2` | 스케줄 칩(h20, radius 5) |
| `border-border` | `#e7e7ea` | 기본 보더 · 하단 구분선(View Header) |
| `border-border-soft` · `border-border-strong` | `#ececef` · `#e6e6ea` | 테이블 그리드 · 강조 보더 |

### 상태(배경+텍스트 쌍)

모든 상태 표기는 "연한 틴트 배경 + 채도 있는 텍스트" 조합으로 통일한다. `StatusTag` 컴포넌트 또는 `statusTones`(tokens.ts)를 사용한다.

| 상태 | 배경 | 텍스트 | 토큰 |
| --- | --- | --- | --- |
| 진행중 | `#e2f4ff` | `#0086ff` | `*-info` / `*-info-bg` |
| 성공 | `#dbfbe6` | `#00c05b` | `*-success` / `*-success-bg` |
| 확인중 | `#fff4d9` | `#e99825` | `*-warning` / `*-warning-bg` |
| 보류중 | `#fff4ed` | `#f38817` | `*-warning-hold` / `*-warning-hold-bg` |
| 실패 | `#ffeeee` | `#fe525c` | `*-error` / `*-error-bg` |
| 제출 | `#f0eaff` | `#783dff` | `*-submit` / `*-submit-bg` |
| 만료 | `#f6f1e2` | `#7d6d3f` | `*-expired` / `*-expired-bg` |
| 종료 | `#f1f1f1` | `#7b7b7b` | `*-closed` / `*-closed-bg` |
| 지연 | — | `#c4382e` | `text-error-delay` |
| 예정 | `#e2f4ff` | `#2e5fd8` | `*-scheduled`(배경은 진행중과 동일) |
| 반려 | `#ffe4f0` | `#f53488` | `*-reject` / `*-reject-bg` |
| 경고 배너 | `#fcf4dc` | `#9a6e00` | `*-notice` / `*-notice-bg` |

추가: 성공 도트·미니 아바타 `#2ebd85`(`*-success-solid`), 진한 그린 텍스트 `#157a50`(`*-success-deep`).

### AI 액센트

AI 기능은 브랜드 레드와 분리된 바이올렛 계열 액센트를 쓴다.

| 토큰 | 값 | 용도 |
| --- | --- | --- |
| `text-ai` / `bg-ai` | `#4a4ec4` | AI 라벨 · 아이콘 칩 텍스트 |
| `bg-ai-tint` | `#eeeffb` | AI 아이콘 칩 · New/DDay 칩 배경 |

## 2. 타이포그래피

모든 UI 텍스트(한국어·영문·숫자 포함)는 **Pretendard**(기본 `font-sans`)를 쓴다. Inter·Preahvihear는 외부 위젯·특이 케이스에 한정하며 시스템에 포함하지 않는다.

| 유틸리티 | 크기 | 역할 |
| --- | --- | --- |
| `text-2xs` | 11px | Tag Label(400) · Chip Label(500) · Step Number(600) · 아바타 이니셜 소형 |
| `text-xs` | 12px | Caption(400) · Caption Medium(500) · 상태 라벨(700) · 타임스탬프 |
| `text-sm` | 12.5px | Body Small(400) · Label(600) · 메타 라벨 |
| `text-base` | 13px | **Body(400)** · Body Medium(500) · Subtitle(600) · Title(700) · 버튼 · 그룹 헤더 |
| `text-md` | 13.5px | Body Large(400) · 목록 강조 |
| `text-lg` | 16px | 화면 소제목(600) · 본문 강조 |
| `text-xl` | 20px | 화면 제목(600·700, letter-spacing -0.008em) · 수치 강조 |
| `text-2xl` | 24px | 통계 수치(700, -0.02em) |
| `text-3xl` | 32px | 히어로 수치(700, -0.03em) |
| `text-title` | 15px | Client 행사 목록 행 제목(500) |
| `text-hero` · `text-hero-cta` · `text-gauge` | 53px · 26.5px · 50px | Client 대시보드 히어로 행사명(600) · 바로가기(600) · 게이지 수치(700) |

- 기본 line-height는 1.4. 큰 수치(20px+)는 1.2~1.5로 조금 여유를 둔다.
- 올캡·어컬러크 라벨은 letter-spacing +0.03~0.1em, 큰 수치는 -0.02~-0.03em.
- 아바타 이니셜: 16px 아바타 Bold 7, 18~24px SemiBold 9~10, 30px Bold 11.

## 3. 반경·간격·그림자

| 유틸리티 | 값 | 용도 |
| --- | --- | --- |
| `rounded-xs` | 5px | 스케줄 칩 |
| `rounded-sm` | 6px | 버튼 · 상태 필 · 배지 테두리 |
| `rounded-md` | 8px | 카드 · 아바타 · 입력 · 내비 항목 |
| `rounded-lg` | 10px | 콘텐츠 카드 · 채팅 버블 |
| `rounded-xl` · `rounded-2xl` | 12px · 20px | 대형 카드 · 사이드 패널 · 연락 카드 |
| `rounded-card` · `rounded-hero` | 14px · 26px | Client 목록·상세 카드 · Client 히어로 |
| `rounded-full` | 999px | 숫자 배지 · 세그먼트 |

- 간격: `gap` 4/6/8/10/12 기본 단계. 수평 패딩은 행 16px, 버튼 14px, 필 8px가 표준.
- 그림자: `shadow-card`(표준 카드) · `shadow-widget`(위젯) · `shadow-segment`(세그먼트) · `shadow-panel`(좌측 드로어) · `drop-shadow-ai`(AI FAB 로고의 검은 그림자).

## 4. 컴포넌트 규격

| 항목 | 규격 |
| --- | --- |
| 기본 버튼(`Button`) | h32 · px 14 · gap 6 · rounded-sm · 라벨 13/500. primary=`bg-brand` 흰 텍스트, secondary=흰 배경 + `border-border` + `text-fg-secondary` |
| 숫자 뱃지(`Badge`) | h18 · px 7 · rounded-full · `bg-brand` · 10.5/600 흰색 |
| 상태 필(`StatusTag`) | h24 · px 8 · gap 4 · rounded-sm · 라벨 12/700 · 아이콘 12~14px. `label`로 톤은 유지한 채 표기만 바꾼다(예: success 톤의 `완료`) |
| 스케줄 칩 | h20 · px 6 · gap 4 · rounded-xs · `bg-surface-chip` · 도트 5px · 11/500 |
| 아이콘 칩 | 34×34 · rounded-md · `bg-ai-tint` · 아이콘 `text-ai` |
| 아바타 | 16(스택) / 24(사이드바, `bg-brand-tint`+`text-brand`) / 30(담당자) px |
| View Header | h52 · px 16 · 하단 1px `border-border` |
| Topbar(`PageTopbar`) | h56 · px 16 · gap 12 · 하단 1px `border-border` · 좌측 제목 13/500, 우측 보조 동작 |
| 본문(`PageBody`) | `bg-surface` · px 24(모바일 16) · py 20 · 세로 gap 16 |
| Client 헤더(`ClientHeader`) | Figma 157:5814. h64 · px 40(모바일 16) · 하단 1px `border-border` · 좌측 로고+「Client Portal」, **가운데** 대시보드·캘린더·알림함 탭(h48 · `bg-surface-sunken`, 활성 탭 h40 `bg-surface`). 문의 기능은 명세 F-07에 없어 Figma 문의함 자리에 알림함을 둔다 |
| Client 알림함 | Figma 221:26740. 최대 폭 1360 · 묶음 gap 14 · 카드 `rounded-lg` · 행 h58(아이콘 칩 34) · 안 읽음은 600 + 7px 도트 |
| Client 알림 상세 | Figma 221:27009. 상단 h52 · 왼쪽 320 카드(gap 14) + 오른쪽 연계 캘린더 · `text-unread`/`bg-unread-bg` 안 읽은 알림 칩. 1024px 미만은 세로로 쌓인다 |
| Client 대시보드 | Figma 157:5395. `bg-surface-sunken` · p 40 · gap 22 · 최대 폭 1361을 575:371:371로 나눈다. 히어로(`rounded-hero` · `text-hero` · `text-hero-cta`) · 카드(`rounded-2xl` · p 24 · 제목 20/700, 내용은 아래 정렬) · 진행 단계(점 37.5 + 이름, `text-gauge` 게이지는 완료율로 칠한다) |
| Client 목록 | Figma 157:4468. 최대 폭 1376 · `rounded-card` · 행 h72 · 제목 `text-title`/500 · D-day 필 h24 `bg-surface-pill` `text-fg-pill` |
| Client 상세 | Figma 157:4535. 폭 640 · 카드 `rounded-card` · p 28 · 최소 높이 444 · 정보 행 h56(아이콘 16 + 라벨 64 + 값), 구분선 없음 |
| Client 캘린더 | Figma 159:6086. 탭 h52 · 월 이동 h44 · 요일 h32 · 주 h102 · 칩 h20. 진행중 `bg-ongoing-bg`/`text-scheduled` · 예정 `*-notice` · 완료 `bg-surface-chip`. 토요일 열 비율 164.5:193.9. 좁은 화면에서는 달력만 가로 스크롤한다 |
| Client 상태 필(`ScheduleStatus`) | `StatusTag` 톤을 쓴다. 완료=success, 진행중=progress, 예정=review |
| 테이블 행 | 헤더 h36 · 스케줄 h44 · 목록 h48 |
| 목록 표(`TableFrame`·`TableHeader`·`TableRow`·`TableMessage`) | 틀 rounded-lg + `border-border` · 헤더 h36 `bg-surface-sunken` 11/600 tracking 0.4px tertiary · 행 min-h48 px16 행 사이 `border-b` |
| 사이드바(`SidebarLogo`·`SidebarNav`·`SidebarNavLink`) | 폭 240 · `bg-surface-sidebar` · 로고 행 h52 · 항목 h32 px10 rounded-sm, 활성 `bg-border` + 600 · 모바일은 왼쪽에서 여는 메뉴 서랍(폭 280, 항목 h44) |
| 모바일 머리글(`AppShell`) | 767px 이하. h52 고정 · 메뉴(☰) · 로고 · 검색 아이콘(각 44×44). 상단바의 검색·앱 설치·사이드바 토글은 숨기고, 앱 설치는 메뉴 서랍에 둔다 |
| 월간 캘린더(`MonthCalendar`) 모바일 | 날짜 옆 요일을 숨기고 월 제목 20px. 달력 아래에 그 달의 행사·할 일 목록(행 h52)을 보여 준다 |
| 앱 프레임 | 기준 폭 1440(Figma) · 사이드바 240 · 콘텐츠 카드 최대 760. 실제 화면은 폭 고정 없이 늘어난다 |
| 토글(`Toggle`) | 트랙 h20·w34·rounded-full · 손잡이 16px · 켬 `bg-brand` |
| 세그먼트(`SegmentControl`) | rounded-full 컨테이너 · 활성 항목 `bg-surface`+`shadow-segment` |
| 텍스트 탭(`TextTabs`) | h44 · 활성 탭 `border-brand` 밑줄(아이콘 탭은 `ViewTabs`) |
| 모달(`Dialog`) | `fixed inset-0` 오버레이 `bg-black/30` · 가울데 정렬 |

## 5. 사용 규칙

1. 새 코드는 토큰 유틸리티만 쓴다. 토큰에 없는 색·크기가 필요하면 먼저 이 문서와 토큰에 추가한 뒤 사용한다.
2. 상태 표기는 색 상수를 직접 쓰지 않고 `StatusTag`/`statusTones`로 통일한다.
3. 브랜드(#ff3939)는 행동 유도(버튼·배지)에, AI 바이올렛은 AI 기능 식별에만 쓴다.
4. 화면 틀은 공통 컴포넌트로만 만든다. 내부 화면은 `AppShell`(사이드바+본문), Client 포털은 모든 화면 상단에 포털 전용 `ClientHeader`를 쓴다. Client 포털에는 내부 사이드바를 쓰지 않는다. 페이지별로 헤더·사이드바를 새로 그리지 않는다.
5. 페이지 폭·높이를 픽셀로 고정하지 않는다(`min-w-[1440px]`, `w-[1361px]` 등 금지). 본문은 화면 폭에 맞춰 늘어나고 768px 미만에서는 한 열로 쌓이며, 넓은 달력·표만 자체 가로 스크롤을 둔다.
6. 다크 모드는 미정의다. 토큰에 다크 팔레트를 추가할 때 `@theme` 확장으로만 반영한다.
