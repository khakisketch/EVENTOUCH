---
name: EVENTOUCH
description: 밝은 작업면에서 행사를 끝까지 운영하는 행사 운영 SaaS
colors:
  brand: "#EA552E"
  brand-hover: "#C7441C"
  brand-pressed: "#A93917"
  brand-text: "#8E351F"
  on-brand: "#19191C"
  on-brand-hover: "#FFFFFF"
  brand-soft: "#FFF1E8"
  brand-tint: "#FDEEE4"
  ink: "#1E2026"
  muted: "#61656C"
  line: "#E5E5E7"
  line-strong: "#8A939F"
  paper: "#FFFFFF"
  ground: "#FFFFFF"
  workspace-ground: "#FFFFFF"
  surface-muted: "#FAFAFB"
  nav: "#FAFBFC"
  nav-hover: "#EFF1F4"
  nav-active: "#FFF0E6"
  nav-text: "#1E2026"
  nav-muted: "#61656C"
  side: "#101114"
  side-line: "#34363B"
  side-text: "#FFFFFF"
  side-muted: "#A9AEB6"
  side-hover: "#FFFFFF14"
  side-active: "#FFFFFF1F"
  side-scroll: "#FFFFFF33"
  danger: "#B21E35"
  danger-soft: "#F7E4E7"
  danger-line: "#E0B4BA"
  success: "#2F6B4F"
  success-soft: "#E4EFE7"
  success-line: "#A8C3B3"
  warning: "#81520E"
  warning-soft: "#FFF4E1"
  warning-line: "#D9BB84"
  info: "#315B82"
  info-soft: "#EAF0F7"
  info-line: "#BDCEDF"
  message-kakao-header: "#FEE500"
  focus: "#2453A6"
typography:
  display:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "clamp(48px, 3.4vw, 56px)"
    fontWeight: 800
    lineHeight: 1.12
    letterSpacing: "-0.05em"
  headline:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: 1.3
    letterSpacing: "-0.025em"
  title:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.35
  console-headline:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 800
    lineHeight: 1.25
    letterSpacing: "-0.035em"
  console-headline-mobile:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: 1.25
    letterSpacing: "-0.035em"
  console-section-title:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.4
  console-context:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  body:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "-0.006em"
  label:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  ctl: "10px"
  card: "16px"
  pill: "999px"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "24px"
  s6: "32px"
  s7: "48px"
  s8: "64px"
components:
  button-primary:
    backgroundColor: "{colors.brand-hover}"
    textColor: "{colors.on-brand-hover}"
    rounded: "{rounded.ctl}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.brand-pressed}"
    textColor: "{colors.on-brand-hover}"
    rounded: "{rounded.ctl}"
    padding: "8px 16px"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.ctl}"
    padding: "8px 16px"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.ctl}"
    padding: "8px 16px"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.danger}"
    rounded: "{rounded.ctl}"
    padding: "8px 16px"
  pill:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "8px 16px"
  pill-active:
    backgroundColor: "{colors.brand-tint}"
    textColor: "{colors.brand-text}"
    rounded: "{rounded.pill}"
    padding: "8px 16px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.ctl}"
    padding: "8px 12px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.side-muted}"
    rounded: "{rounded.ctl}"
    padding: "8px 12px"
  nav-item-active:
    backgroundColor: "{colors.side-active}"
    textColor: "{colors.side-text}"
    rounded: "{rounded.ctl}"
    padding: "8px 12px"
  ledger-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "0"
    padding: "12px 0"
  feedback-error:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    rounded: "{rounded.ctl}"
    padding: "12px 16px"
  feedback-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    rounded: "{rounded.ctl}"
    padding: "12px 16px"
  status-chip:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
---

# EVENTOUCH 디자인 지침

이 문서에는 **지금 지키는 규칙만** 적는다. 결정이 바뀌면 아래에 덧붙이지 말고 해당 줄을 고친다. 바뀐 이유와 옛 내용은 [디자인 결정 기록](docs/design-decisions.md)에 남긴다. 기록과 이 문서가 다르면 이 문서가 맞다.

- 위 frontmatter는 디자인 도구 입력이고, 실제 값의 정본은 `apps/web/app/tokens.css`다. 값이 바뀌면 둘을 맞춘다.
- 동작·복구·용어는 [UX-CONTRACT.md](UX-CONTRACT.md), 고객 수용 범위는 [계약 범위](docs/CONTRACT-SCOPE.md), 실제 기기 확인은 [기기 점검표](scripts/device-checklist.md)에 있다.
- `apps/web/AGENTS.md`의 Astryx 규칙은 부품 사용법이다. 버튼 역할과 모양은 이 문서가 우선한다.
- 고객이 승인한 배너와 게시한 참가자 화면 디자인은 행사 데이터다. 공통 모양으로 덮어쓰지 않는다.

## 1. 바탕 원칙

- 흰 작업면, 얇은 선, 조용한 회색 글자. 주황은 그 화면의 주 행동 하나에만 쓴다.
- 운영자가 지금 할 일을 숫자나 참고 정보보다 먼저 보인다.
- 목록은 줄(행)로 그린다. 목록을 카드로 하나씩 감싸지 않는다.
- 큰 숫자는 숫자가 핵심인 화면(행사 홈, 기간 분석, 보고서)에서만 쓴다.
- 한 화면에서 좋았던 모양을 다른 화면에 자동으로 퍼뜨리지 않는다.
- 화면에 이미 보이는 말을 설명 문장으로 되풀이하지 않는다.

## 2. 버튼

| 역할 | 모양 (`variant`) | 쓰는 곳 | 한도 |
|---|---|---|---|
| 주 행동 | 진한 주황 바탕 + 흰 글자 (`primary`) | 이 화면에서 꼭 할 일 | 화면 또는 팝업에 하나 |
| 보조 행동 | 흰 바탕 + 테두리 (`secondary`) | 비슷한 무게의 다른 선택 | 기본값으로 쓰지 않는다 |
| 조용한 행동 | 글자만 (`ghost`) | 필터, 초기화, 이동, ⋯ | 누르는 영역은 44px |
| 위험한 행동 | 빨간 글자 (`destructive`) | 삭제, 취소, 철회 | 항상 확인 팝업 |

- **주황 버튼은 한 가지다.** `--action-primary`(#C7441C)에 흰 글자, 누르면 `--action-primary-pressed`. 밝은 주황 `--brand`는 표식에만 쓰고, 어두운 바탕 위의 주 버튼만 `--action-primary-on-dark`를 쓴다.
- **모서리는 10px 한 가지다.** `--r-ctl`. 버튼과 입력칸이 같다.
- 누르는 영역은 콘솔 44px 이상, 참가자 화면 48px 이상이다.
- 상태 표시(알약)는 버튼처럼 보이지 않게 하고, 색과 함께 글자나 모양으로도 구분한다.
- 모든 `ProductButton`은 `variant`를 적는다. `tests/web-button-roles.test.cjs`가 파일별 보조 버튼 수를 지킨다.

## 3. 실행은 먼저 묻는다

무엇을 실행하는 버튼은 모두 **가운데 확인 팝업으로 먼저 묻고, 확인해야 실행한다.** 게시, 발송, 시작, 마감, 승인, 취소, 삭제가 모두 해당한다.

- 팝업 제목과 확인 버튼은 누른 버튼과 같은 말을 쓴다. 「투표 마감」을 누르면 「투표 마감」으로 묻는다.
- 누구에게, 몇 명에게, 무엇이 바뀌는지 한두 줄로 적는다.
- 버튼 순서는 취소가 앞, 실행이 뒤다. 삭제는 처음 초점을 취소에 둔다.
- 코드는 `ConsoleConfirm`(기본값 `dialog`)과 `useActionConfirm`을 쓴다.
- **묻지 않는 것:** 이미 연 팝업·폼 안의 저장, 무대에서 때를 맞춰 누르는 조작(다음·돌리기·멈추기·내리기·가리기), QR 스캔, 인쇄, 내려받기.
- 저장하지 않은 내용을 두고 나갈 때의 브라우저 확인은 UX-CONTRACT.md 「확인창 기준」을 따른다.

## 4. 팝업

콘솔에서 새로 여는 창은 **모두 가운데 팝업**이다. 오른쪽 서랍과 아래에서 올라오는 시트를 쓰지 않는다. 상세 보기, 만들기, 고치기, 설정, 크게 보기, QR, 확인이 모두 같다. 참가자 상세도 예외가 아니다.

- 뒤 화면은 그대로 두고 어둡게 덮는다. 닫으면 연 버튼으로 초점이 돌아간다.
- 닫는 길은 닫기 버튼, Escape, 바깥 누르기다. 쓰던 내용이 있으면 먼저 묻고, 처리 중에는 닫히지 않는다.
- 내용이 길면 제목과 아래 버튼은 고정하고 가운데만 스크롤한다.
- 휴대폰에서도 가운데에 띄우고 좌우 여백을 둔다. 글자나 버튼이 잘리지 않아야 한다.
- 참가자 상세처럼 차례로 넘겨 보는 팝업은 「이전·다음」과 「n / N」을 팝업 안에 둔다.
- 팝업 위에 팝업은 확인 팝업 하나까지만 겹친다.
- 휴대폰의 왼쪽 메뉴와 버튼 아래에 붙는 작은 목록(필터, 행사 바꾸기, ⋯)은 팝업이 아니므로 그대로 둔다.

## 5. ⋯ 버튼

목록의 줄에는 **지금 할 일 하나만 밖에 두고, 나머지 실행은 ⋯ 안에 넣는다.** 예: 공지 줄은 「게시」만 보이고 수정·게시 내리기·삭제는 ⋯ 안에 있다.

- ⋯는 줄의 오른쪽 끝, 같은 자리에 둔다. 누르는 영역은 44px이고 이름은 「(대상) 더 보기」다.
- 안의 항목은 동사로 적고 삭제는 맨 아래에 빨간 글자로 둔다. 항목을 누르면 3번 규칙대로 먼저 묻는다.
- **⋯에 넣지 않는 것:** 화면의 주 행동, 켜고 끄는 스위치, 오류를 풀거나 결과를 다시 확인하는 버튼.
- 안에 넣을 것이 하나뿐이면 ⋯를 만들지 않고 그대로 보인다.
- 긴 목록의 다음 내용을 부르는 「더 보기 (n)」는 이 규칙과 별개다.
- 꼭 정해야 하는 설정은 접어 두지 않는다. 안 해도 되는 설정과 참고 정보만 접는다.

## 6. 글자·모서리·간격

| 항목 | 값 |
|---|---|
| 글꼴 | Pretendard |
| 굵기 | 400(본문) · 600(강조) · 800(제목)만 (`--fw-regular`, `--fw-strong`, `--fw-heavy`) |
| 크기 | 12 · 14 · 15 · 18 · 22 · 28, 큰 숫자 34 · 48 (`--text-xs`부터 `--text-2xl`, `--text-num`, `--text-stage`) |
| 모서리 | 버튼·입력 10 (`--r-ctl`) · 카드·팝업 16 (`--r-card`) · 알약 999 (`--r-pill`) |
| 간격 | 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 (`--s1`부터 `--s8`) |

- 새 화면과 고치는 화면은 이 값만 쓴다. 옛 이름(`--radius-*`, `--small`, `.status-chip`)은 아직 옮기지 않은 화면을 위해 남아 있다.
- 한글은 `word-break: keep-all`을 기본으로 한다. 아주 긴 이름과 빈 목록으로도 확인한다.
- 이름표 인쇄, 대형 화면, 보고서 슬라이드 안은 따로 정한 크기를 쓴다.
- `tests/web-design-tokens-guard.test.cjs`가 새 px·hex 값을 막는다.

## 7. 화면 틀과 메뉴

- 왼쪽 메뉴는 8개다: 행사 홈 · 참가자·출입 · 문자·알림톡 · 라이브 이벤트 · 부스·포토 · 행사 안내 페이지 · 사진 보고서 · 행사 설정. 정본은 `console-navigation.ts`의 `EVENT_MENU_GROUPS` 하나다.
- 메뉴 이름, 화면 제목, 그 화면으로 가는 링크는 같은 이름을 쓴다.
- 화면 머리는 제목 → 설명 한 줄 → 오른쪽에 새로고침·보조·주 버튼 → 탭 순서다. 휴대폰은 행사명 → 제목과 주 버튼 → 설명 → 탭 순서다.
- 화면을 바꾸는 탭은 밑줄 모양, 목록을 거르는 탭은 알약 모양이다. 같은 묶음에서 탭 자리는 움직이지 않는다.
- 내용 폭은 1680px까지다. 390px에서 가로로 넘치지 않아야 하고, 표는 휴대폰에서 세로로 다시 쌓는다.
- 불러오는 동안에는 화면 모양의 자리 표시를 보이고 머리와 탭은 그대로 둔다. 움직임 줄이기 설정을 따른다.

## 8. 알림과 상태

- 알림은 `ConsoleNotice` 한 모양이다: 상태 표시, 한 문장, 오른쪽에 글자 버튼 하나. 버튼은 주황으로 칠하지 않는다.
- 빈 화면은 `ConsoleEmptyState`로 무엇이 없는지와 다음 할 일을 말한다. 읽기 실패는 빈 화면과 다르게 보인다.
- 초록은 완료, 앰버는 사람을 기다리는 일, 빨강은 문제, 파랑은 안내다.
- 권한이 없거나 보관된 행사에서는 실행 버튼을 비활성으로 두고 이유를 적는다. 참가자 상세만 쓸 수 없는 버튼을 숨긴다.

## 9. 공용 부품

- 콘솔(`apps/web/app/console/console-ui/`): `ConsolePage`, `ConsoleDialog`, `ConsoleConfirm`, `ConsoleNotice`, `ConsoleEmptyState`, `ConsoleSection`, `ListRow`, `CountTabs`, `StatusPill`, `StatCard`, `ConsoleAvatar`, `DeviceFrame`.
- 참가자(`apps/web/app/event/[slug]/ui/`): `AttendeeSurface`, `AttendeeCard`, `AttendeeListRow`, `AttendeeSectionHeader`, `AttendeeStateMessage`, `BottomAction`, `AttendeeStep`.
- 같은 일을 하는 부품을 화면마다 새로 만들지 않는다. 모자라면 공용 부품에 선택 속성을 더한다.
- 날짜·파일·선택 상자는 브라우저 기본 컨트롤을 쓴다.
- 참가자 화면의 색은 `lib/event-palette.ts`가 행사 색에서 만든다. 글자 대비는 4.5:1 이상이다.

## 10. 콘솔 화면별 지금 모습

### 행사 목록·만들기
- 개수 탭(전체·준비 중·진행 중·종료), 검색, 목록/달력 전환, 「새 행사 만들기」.
- 만들기는 이름과 날짜를 먼저 받는다. 추가 설정만 접는다. 넓은 화면은 옆에 만들어질 행사 요약을 보인다.

### 행사 홈
- 머리는 행사명과 날짜·시간·장소다.
- 준비 중: 「행사 준비」(필수 준비 n/m)와 「참가 신청」(정원 대비, 최근 14일).
- 진행 중: 어두운 입장 카드에 누적 입장과 입장률(참가 확정 기준), 아래에 「지금 할 일」과 「오늘의 일정」.
- 할 일은 3개까지 보이고 나머지는 펼친다. 취소 기록·발송·경품 확인은 접지 않는다.
- 종료: 마감 상태와 최종 입장률, 큰 버튼은 「결과 보고서 보기」. 기간 분석은 여기서 들어간다.

### 참가자 리스트·현장 등록·참가 접수
- 한 줄짜리 명단이다. 위에 상태별 개수 탭, 검색, 필터, 내보내기·가져오기, 주 버튼 「참가자 추가」.
- 줄을 누르면 참가자 상세 팝업이 열린다. 순서는 누구인지 → 출입·티켓 → 주 행동 하나 → 신청 정보 → 현장 기록 → 경품 → 추가 관리다.
- 「참가자 추가」는 신청 양식의 모든 항목을 양식 순서대로 보이고 등록 방식을 맨 끝에 둔다.
- 명단 가져오기는 파일 선택 → 열 연결·확인 → 등록 완료 세 단계다.

### 입장·퇴장
- 처리할 동작(입장/퇴장)을 먼저 고르고 티켓을 스캔한다. 입장은 초록, 퇴장은 파랑이다.
- 결과는 「다음 참가자」를 누를 때까지 남는다.
- 접속 주소와 QR은 운영자용이며 참가자 티켓 QR과 다르게 보이게 한다.

### 문자·알림톡
- 「보내기 · 보낸 내역 · 템플릿 설정」 세 화면이고 화면 안에 탭 줄이 없다.
- 보내기는 방법 → 받는 사람 → 내용 → 보낼 때 순서다. 옆에 휴대폰 미리보기, 아래에 주황 버튼 하나.
- 보낸 내역은 「알림톡 | 문자」로 먼저 나누고 예약·완료·실패·취소를 고른다.
- 템플릿은 카드마다 켜기·끄기 스위치가 있고, 켠 것만 보내기에 나온다.

### 라이브 이벤트
- 「라이브 이벤트 현황」 한 화면이다. 카드를 누르면 띄울 화면을 고르는 팝업이 열리고, 확인하면 실행된다.
- 만들기는 추첨 / 투표 / 퀴즈·질문·평가 / 화면으로 묶는다. 종류별 설정은 카드의 「설정」에서 들어간다.
- 고르거나 미리 보는 것만으로 시작하거나 대형 화면에 띄우지 않는다.
- 아래 「화면 연결」에서 발표 화면을 열고, 「실시간 화면 보기」에서 어느 기기에 무엇이 나오는지 본다.
- 경품 지급은 확인 필요 → 지급 대기 → 완료 순서로 보인다.

### 부스·포토
- 부스 추가는 인증 방식 → 부스 정보 두 단계다. 부스 지도와 완주 경품은 각각 자기 화면이다.
- 완주 경품은 스위치로 켜고 끈다. 이용권은 없음·증가·감소로만 부른다.
- 포토 이벤트는 「참가자 사진 | 전체 이벤트」 두 탭이다.

### 행사 안내 페이지
- 탭은 「페이지 구성 | 화면 디자인 | 공지 관리」다. 공지, 타임테이블, 행사장 정보, 게시판은 공지 관리 안에 있다.
- 공지와 일정은 가운데 팝업에서 쓰고, 옆 휴대폰에는 지금 쓰는 내용만 보인다.
- 초안 저장과 게시를 구분하고 게시 상태는 한 곳에서만 말한다.

### 사진 보고서
- 보고서는 16장 슬라이드를 기본으로 하고 글상자·사진·도형을 자유롭게 옮긴다. 제목은 보고서 줄에서 바로 고친다.
- 현장 사진은 구역에 맞는 슬라이드에 처음부터 올라가 있다. 사람이 뺀 사진은 다시 넣지 않는다.
- 슬라이드 모양은 MAI Partners 고정이고 내보내기는 PDF뿐이다.
- 현장 사진 관리는 8개 구역 타일과 사진 목록이다. 사진을 누르면 가운데 팝업으로 크게 본다.

### 행사 설정
- 「기본 정보 | 운영 기능 | 진행 단계」 세 탭과 참가자 양식 설정이다.
- 저장 버튼은 어느 구역을 저장하는지 이름을 말한다. 저장해야 적용되는 값을 즉시 바뀌는 스위치처럼 보이지 않게 한다.

### 고객사·팀·권한
- 한 줄짜리 목록과 개수 탭이다. 줄을 누르면 가운데 팝업에서 상세를 보고 고친다.
- 솔라피 연결 정보는 「팀·권한 › 연동·활동」에서 넣고, 저장한 비밀값은 다시 보이지 않는다.

## 11. 참가자·대형 화면

- **참가자 홈**은 배너, 안내 한 줄, 네 칸(모바일 티켓 · 행사 안내 · 공지사항 · 프로그램), 현장 문의뿐이다. 다른 카드를 덧붙이지 않는다.
- **행사 안내**에 시간표·타임테이블 이미지·장소가 있고, **프로그램**에는 이벤트만 있다. 아래 메뉴는 홈 · 행사 안내 · 프로그램 · 내 티켓이다.
- **신청**은 한 페이지에서 단계만 표시하고, 필수·선택을 구분한다. 신청 정보는 티켓 안에 있다.
- **티켓**은 행사가 끝나면 입장권이 아니라 기록으로 보인다.
- **대형 화면**에는 운영자용 안내나 버튼이 나오지 않는다. 연결이 끊기면 마지막 화면을 유지하고 작은 한 줄로 알린다. 정답은 공개한 뒤에만 보인다.
- 콘솔에서 정한 값과 진행 단계가 참가자 휴대폰·대형 화면·티켓·메시지·보고서에 똑같이 나온다.
- 스태프 전용 화면(`/staff`)은 동결 상태이고 새 입구를 만들지 않는다. 2026-12-02 보류: 스태프 전용 입구는 MVP 밖, 입퇴장은 콘솔 현장 관리로(지금 이름은 입장·퇴장).

## 12. 아직 화면이 따라오지 못한 곳

2026-12-28에 정한 규칙을 코드에 아직 옮기지 않은 곳이다. 옮기면 이 표에서 지운다.

| 규칙 | 남은 곳 |
|---|---|
| 가운데 팝업 (4번) | 참가자 상세, 참가 접수, 고객사, 팀·권한, 행사 설정, 현장 사진 크게 보기, 데스크 접속 QR·안내판, 행사 안내 QR, 보류 중인 현장 모드의 화면 꾸미기 |
| ⋯ 버튼 (5번) | 줄에 버튼이 여러 개 보이는 목록 전체. 지금은 프로그램 목록만 ⋯ 메뉴가 있다 |
| 모서리 10 (6번) | `--radius-medium`(12)을 쓰는 공용 링크 버튼과 옛 화면 |
