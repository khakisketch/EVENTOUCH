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
- 큰 숫자는 숫자가 핵심인 화면(행사 홈, 통계, 보고서)에서만 쓴다.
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

- 팝업 제목과 확인 버튼은 누른 버튼과 같은 말을 쓴다. 「투표 마감」을 누르면 「투표를 마감할까요?」 「마감하기」로 묻는다.
- 누구에게, 몇 명에게, 무엇이 바뀌는지 한두 줄로 적는다.
- 버튼 순서는 취소가 앞, 실행이 뒤다. 삭제는 처음 초점을 취소에 둔다.
- 묻는 동안 그 일이 이미 끝났으면(다른 사람이 먼저 했으면) 묻는 창은 저절로 사라진다.
- 코드는 만들기·고치기 창 안에서는 `EventAsk`, 그 밖에는 `ConsoleConfirm`과 `useActionConfirm`을 쓴다.
- **묻지 않는 것:** 이미 연 창 안의 저장, 무대에서 때를 맞춰 누르는 조작(돌리기·멈추기·다음), QR 스캔, 인쇄, 내려받기. TV 없이 뽑는 추첨은 뽑는 즉시 기록되므로 먼저 묻는다.
- 저장하지 않은 내용을 두고 나갈 때의 브라우저 확인은 UX-CONTRACT.md 「확인창 기준」을 따른다.

## 4. 팝업

콘솔에서 새로 여는 창은 **모두 가운데 팝업**이다. 오른쪽 서랍과 아래에서 올라오는 시트를 쓰지 않는다. 상세 보기, 만들기, 고치기, 설정, 크게 보기, QR, 확인이 모두 같다.

- 뒤 화면은 그대로 두고 어둡게 덮는다. 닫으면 연 버튼으로 초점이 돌아간다.
- 닫는 길은 오른쪽 위 ✕, Escape, 바깥 누르기다. 처리 중에는 닫히지 않는다.
- 내용이 길면 제목과 아래 버튼은 고정하고 가운데만 스크롤한다.
- 휴대폰에서도 가운데에 띄우고 좌우 여백을 둔다. 글자나 버튼이 잘리지 않아야 한다.
- 참가자 상세처럼 차례로 넘겨 보는 팝업은 「이전·다음」과 「n / N」을 팝업 안에 둔다.
- 팝업 위에 팝업은 확인 팝업 하나까지만 겹친다.
- 휴대폰의 왼쪽 메뉴와 버튼 아래에 붙는 작은 목록(행사 바꾸기, ⋯)은 팝업이 아니므로 그대로 둔다.

### 만들기·고치기·설정은 하나씩 묻는다

만들기·고치기·설정 창(`StepDialog`)은 **한 번에 질문 하나만** 보인다. 답하면 다음 질문으로 넘어간다. 칸을 모아 둔 창은 만들지 않는다. 소유자가 한 화면으로 두기로 한 「참가자 추가」만 예외다. 그 창도 소속이 있는지는 먼저 하나만 묻고 연다.

- 창의 제목이 곧 질문이다. 고르는 질문은 누르면 바로 넘어가고, 적는 질문은 「다음」을 누른다. 왼쪽 위 화살표로 앞 질문에 돌아간다.
- 만들 때는 마지막에 모은 답을 줄로 보이고 「이대로 …할까요?」로 묻는다. 줄을 누르면 그 질문만 다시 연다.
- 고칠 때는 「바꿀 것을 누르세요」 목록에서 하나를 누르고 「바꾸기」를 누른다. 그 답 하나만, 방금 읽은 값 위에 바로 저장한다. 그사이 다른 사람이 같은 답을 바꿨으면 그 값을 보이고 한 번 더 묻는다.
- 안 해도 되는 답은 건너뛰는 글자 버튼을 둔다(「제한 없이 받기」, 「나중에 적기」). 주 버튼 이름을 ✕와 같은 뜻으로 짓지 않는다.
- 누를 수 없는 까닭은 주 버튼 바로 위 한 줄로 말한다. 사진을 올리는 동안 주 버튼은 기다린다.
- 적은 것이 있으면 닫을 때 같은 창 안에서 묻는다(「그만 만들까요?」). 창을 떠나 다른 화면으로 가는 버튼도 똑같이 먼저 묻는다. 새로고침하거나 탭을 닫을 때는 브라우저가 묻는다.
- 두 번 누른 것의 둘째 누름은 방금 열린 창이나 바뀐 질문에 닿지 않는다(`ConsoleDialog`). 「다음」을 두 번 눌러 처음 보는 실행 버튼까지 눌리지 않게 한다. 같은 질문에서 버튼이 사라져 다른 버튼이 그 자리로 와도 같다. 같은 버튼을 거듭 누르거나 다른 줄을 빠르게 고르는 것은 모두 듣는다.
- 서버의 답을 받지 못했으면 됐는지 모른다고 그대로 말한다. 적은 것은 남기고, 같은 버튼을 다시 누르면 같은 요청을 다시 보낸다. 이때 닫으면 "저장되지 않습니다"라고 하지 않고 「확인하지 않고 닫을까요?」로 묻는다.
- 만든 것을 TV에 보일 수 있으면 같은 창에서 「어느 화면에 띄울까요?」까지 이어진다.

## 5. ⋯ 버튼

목록의 줄에는 **지금 할 일 하나만 밖에 두고, 나머지 실행은 ⋯ 안에 넣는다.** 예: 공지 줄은 「화면에 띄우기」만 보이고 고치기·맨 위에 고정·삭제는 ⋯ 안에 있다.

- ⋯는 줄의 오른쪽 끝, 같은 자리에 둔다. 화면 머리에서는 주 버튼 뒤다. 누르는 영역은 44px이고 이름은 「(대상) 더 보기」다.
- 안의 항목은 동사로 적고 삭제는 맨 아래에 빨간 글자로 둔다. 항목을 누르면 3번 규칙대로 먼저 묻는다.
- **⋯에 넣지 않는 것:** 화면의 주 행동, 켜고 끄는 스위치, 오류를 풀거나 결과를 다시 확인하는 버튼.
- 안에 넣을 것이 하나뿐이면 ⋯를 만들지 않고 그대로 보인다.
- 정해야 하는 것과 할 일은 접어 두지 않는다. 긴 목록은 처음 몇 줄을 보이고 버튼 하나로 나머지를 잇는다(`useMore`). 새로 나온 첫 줄로 초점이 옮겨 간다.

## 6. 글자·모서리·간격

| 항목 | 값 |
|---|---|
| 글꼴 | Pretendard |
| 굵기 | 400(본문) · 600(강조) · 800(제목)만 (`--fw-regular`, `--fw-strong`, `--fw-heavy`) |
| 크기 | 12 · 14 · 15 · 18 · 22 · 28, 창의 질문 25, 큰 숫자 34 · 48 (`--text-xs`부터 `--text-2xl`, `--text-ask`, `--text-num`, `--text-stage`) |
| 모서리 | 버튼·입력 10 (`--r-ctl`) · 카드·팝업 16 (`--r-card`) · 알약 999 (`--r-pill`) |
| 간격 | 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 (`--s1`부터 `--s8`) |

- 새 화면과 고치는 화면은 이 값만 쓴다. 옛 이름(`--radius-*`, `--small`, `.status-chip`)은 아직 옮기지 않은 화면을 위해 남아 있다.
- 한글은 `word-break: keep-all`을 기본으로 한다. 아주 긴 이름과 빈 목록으로도 확인한다.
- 이름표 인쇄, 대형 화면, 보고서 슬라이드 안은 따로 정한 크기를 쓴다.
- `tests/web-design-tokens-guard.test.cjs`가 새 px·hex 값을 막는다.

## 7. 화면 틀과 메뉴

- 왼쪽 메뉴는 8개다: 행사 홈 · 참가자 등록 · 문자·알림톡 · 입장·퇴장 · 이벤트 · 부스 설정 · 결과 보고서 · 행사 설정. 행사 전에 할 일 → 행사 날 할 일 → 끝난 뒤 할 일 차례다. 여닫지 않고, 안에 무엇이 있는지 이름 아래 작은 글자로 늘 보인다. 정본은 `console-navigation.ts`의 `EVENT_MENU_GROUPS` 하나다.
- **대형 화면은 메뉴가 아니다.** 이벤트·공지사항·입장·퇴장에서 만들거나 고른 자리에서 바로 띄우고, 같은 자리에서 내린다. 여러 TV에 지금 무엇이 나오는지는 「이벤트 진행」의 「라이브 화면」이 새 창으로 보여 준다. 참가자 화면 꾸미기는 행사 설정 안에 있다.
- 메뉴 이름, 탭 이름, 화면 제목, 그 화면으로 가는 링크는 같은 이름을 쓴다.
- 기다리는 일이 있으면 메뉴 줄과 그 탭에 같은 표시를 붙인다(승인 대기 수, 「확인」).
- 행사 이름은 위쪽 줄에만 있다. 화면 머리에서 되풀이하지 않는다.
- 화면 머리는 제목(오른쪽에 버튼) → 설명 한 줄 → 탭 순서다. 설명이 없는 화면도 그 한 줄 자리를 비워 둔다. 900px 이하에서는 제목과 버튼 → 탭 → 설명 순서다. 그래서 같은 메뉴 안에서 탭을 바꿔도 탭 자리가 움직이지 않는다. 휴대폰에서 제목이 버튼에 밀려 잘리면 버튼을 짧게 적는다(「라이브」 「만들기」). 읽어 주는 이름은 줄이지 않는다.
- 화면을 바꾸는 탭은 밑줄 모양, 목록을 거르는 탭은 알약 모양이다.
- 메뉴에 없는 화면(공지사항, 화면 꾸미기, 명단 가져오기)은 제목 위에 온 곳으로 돌아가는 링크 하나를 둔다.
- 내용 폭은 1680px까지다. 390px에서 가로로 넘치지 않아야 한다. 넓은 표는 자기 폭이 좁아지면 줄 목록으로 바뀐다(참가자 명단은 900px).
- 불러오는 동안에는 화면 모양의 자리 표시를 보이고 머리와 탭은 그대로 둔다. 움직임 줄이기 설정을 따른다.

## 8. 알림과 상태

- 알림은 `ConsoleNotice` 한 모양이다: 상태 표시, 한 문장, 오른쪽에 글자 버튼 하나. 버튼은 주황으로 칠하지 않는다.
- 행사 화면 맨 위의 한 줄은 `PageNotices`가 맡는다: 방금 끝낸 일, 최신 내용을 읽지 못함, 보관한 행사("보관한 행사라 볼 수만 있습니다."), 권한 없음("이 계정은 볼 수만 있습니다. … 담당 운영자에게 권한을 요청하세요."). 이때 쓰는 버튼은 그리지 않고, 없는 버튼 이름을 문장에 적지 않는다.
- 빈 화면은 `ConsoleEmptyState`로 무엇이 없는지와 다음 할 일을 말한다. 다 읽지 못했으면 "없습니다"라고 하지 않는다. 숫자를 읽지 못했으면 「확인 불가」다.
- 초록은 완료, 앰버는 사람을 기다리는 일, 빨강은 문제, 파랑은 안내다.
- 수는 「1,000명」처럼 쉼표와 단위를 함께 적는다.

## 9. 공용 부품

- 콘솔 화면 틀(`apps/web/app/console/console-ui/`): `ConsolePage`, `ConsoleSection`, `SectionTabs`, `CountTabs`, `Seg`, `FindField`, `BigRows`, `RowMenu`, `Switch`, `StatusPill`, `ConsoleAvatar`, `ConsoleNotice`, `ConsoleEmptyState`, `DeviceFrame`, `PreviewHead`.
- 콘솔 창: 하나씩 묻는 `StepDialog`와 그 안의 `StepParts`(고르기·적기·줄·메모), 주소와 QR을 건네는 `StepLink`, 예·아니요만 묻는 `ConsoleConfirm`, 그 밖의 넓은 창 `ConsoleDialog`(폭 600 또는 960).
- 행사 화면이 함께 쓰는 것(`apps/web/app/console/events/[id]/`): `PageNotices`, `use-event-steps`(저장 직전에 다시 읽고 보낸다), `EventAsk`, `use-more`, 화면에 띄우고 내리는 `to-screen/`.
- 참가자(`apps/web/app/event/[slug]/ui/`): `AttendeeSurface`, `AttendeeCard`, `AttendeeListRow`, `AttendeeSectionHeader`, `AttendeeStateMessage`, `BottomAction`, `AttendeeStep`.
- 같은 일을 하는 부품을 화면마다 새로 만들지 않는다. 모자라면 공용 부품에 선택 속성을 더한다.
- 처리 이름은 `lib/command-names.ts` 한 곳에서 읽는다. 버튼·알림·기록이 같은 말을 쓴다.
- 버튼의 접근 이름에는 눈에 보이는 말이 그대로 들어 있다.
- 날짜·파일·선택 상자는 브라우저 기본 컨트롤을 쓴다.
- 참가자 화면의 색은 `lib/event-palette.ts`가 행사 색에서 만든다. 글자 대비는 4.5:1 이상이다.

## 10. 콘솔 화면별 지금 모습

### 행사 목록·만들기
- 개수 탭(전체·준비 중·진행 중·종료), 검색, 목록/달력 전환, 「새 행사 만들기」. 진행 중인 행사가 하나면 처음 들어올 때 그 행사 홈이 바로 열린다.
- 만들기는 이름 → 날짜 → 시간 → 고객사 → 「이대로 만들까요?」다. 「지난 행사 복사하기」로도 시작한다. 만든 뒤 「신청을 받을까요?」로 이어진다.

### 행사 홈
- 진행 단계(기획 · 준비 · 진행 · 종료) 한 줄에서 다음 단계만 누를 수 있다. 누르면 그 단계로 가기 전에 볼 것을 하나씩 묻는다.
- 단계마다 큰 버튼 하나: 준비·진행은 「입장·퇴장 열기」, 종료는 「결과 보고서 보기」.
- 「지금 할 일」은 줄 하나가 할 일 하나다. 이름·까닭·개수가 있고 줄 전체를 누른다.
- 어두운 카드에 누적 입장과 입장률(참가 확정 기준), 그 옆에 참가자 수와 오늘 일정이 있다.

### 참가자 등록 (양식 설정 · 참가자 명단 · 현장 등록)
- 양식 설정은 신청서 항목 목록과 휴대폰 미리보기다. 「신청 열기」가 정원 → 확정 방식 → 확인을 묻고 링크와 QR을 준다. 고친 양식은 따로 게시하지 않아도 바로 나간다.
- 명단은 한 줄에 한 사람이다. 위에 상태별 개수 탭, 검색, 필터, 주 버튼 「참가자 추가」. 내보내기는 ⋯ 안에 있다. 여러 명을 고르면 아래에 「고른 참가자에게 할 일」이 나온다.
- 소속이 곧 그룹이다. 「한 명씩 | 소속별」에서 「소속별」을 고르면 소속이 한 줄씩 나오고, 누르면 그 소속 사람들이 나온다. 소속 칸은 누르면 이미 있는 소속을 보여 준다. 비어 있으면 「소속 없음」이라고 적는다.
- 이름을 누르면 참가자 상세 창이 열린다. 순서는 누구인지 → 출입·티켓 → 주 행동 하나 → 신청 정보 → 현장 기록 → 경품이다.
- 「참가자 추가」는 먼저 「소속이 있나요?」만 묻는다(소속 있음 · 소속 없음). 누르면 상세 창이 뜨고, 그 창은 신청 양식의 모든 항목을 양식 순서대로 보이고 등록 방식을 맨 끝에 둔다. 「소속 없음」으로 온 창은 소속이 「없음」이고, 제목 앞의 ‹로 질문에 돌아간다. 신청 양식이 소속을 꼭 받는 행사에서는 묻지 않는다.
- 명단 가져오기는 파일 선택 → 열 연결·확인 → 등록 완료 세 단계다. 신청 양식에 없는 열이 있으면 등록하기 전에 질문으로 추가할지 묻는다.

### 문자·알림톡 (보낸 내역 · 템플릿 설정)
- 첫 화면은 「보낸 내역」이다. 보내기는 따로 화면이 없고 제목 오른쪽의 「메시지 보내기」가 여는 창 하나다.
- 창은 하나씩 묻는다: 무엇으로 보낼까요 → 어떤 내용을 → 누구에게 → 언제 → 「N명에게 지금 보낼까요?」. 사진, 비어 있는 장소·시간, 이름으로 고르기, 날짜, 알림톡 대신 문자는 필요할 때만 묻는다.
- 마지막 확인에는 받는 사람, 보낼 때, 받는 사람이 볼 글이 그대로 나온다. 줄을 누르면 그것만 고친다. 「연습으로 기록만 남기기」는 이 창의 맨 끝에 있다.
- 글 칸에는 `{{이름}}`이 아니라 `[이름]`으로 보인다. 받는 사람마다 달라지는 말은 칸 아래 버튼으로 넣는다.
- 긴 문자와 사진 문자에는 제목이 함께 나간다. 제목은 저절로 붙고, 미리보기에 받는 사람이 볼 그대로 보인다. 보내는 날짜는 덧붙이지 않는다.
- 보낸 내역은 「알림톡 | 문자」로 먼저 나누고, 그 안은 「보낼 예정」과 「보냄」 두 묶음이다. 줄에는 버튼을 두지 않는다. 줄을 누르면 창이 열리고 지금 보내기, 취소, 고치기, 새로 보내기를 그 안에서 한다.
- 시각이 지났는데 눌러야 나가는 예약은 맨 위에서 먼저 알린다. 제목 찾기는 보낸 것이 열 건을 넘을 때만 나온다.
- 템플릿은 줄마다 켜기·끄기 스위치와 「삭제」가 있고, 켠 것만 보낼 때 나온다. 줄을 누르면 창에서 보고 고친다. 자동 안내는 켜진 규칙이나 서버가 저절로 끈 규칙이 있을 때만 보인다.

### 입장·퇴장
- 입장과 퇴장을 먼저 고르고 티켓을 스캔한다. 입장은 초록, 퇴장은 파랑이고 이름이 크게 나온다. 결과는 다음 사람을 처리할 때까지 남는다. 퇴장한 사람이 받을 경품이 있으면 가운데 창이 열려 그 자리에서 건넨다.
- 제목 오른쪽에는 「화면에 띄우기」와 ⋯만 있다. TV에 나오는 동안에는 어느 TV인지와 「내리기」가 그 자리에 보인다.
- 출입구를 더하고 고치는 「출입구 설정」은 ⋯ 안에 있다. 받는 것을 입장에서 퇴장으로 바꾸면 받기가 멈추고, 다시 받을지 묻는다.
- 접속 주소와 QR은 운영자용이며 참가자 티켓 QR과 다르게 보이게 한다.

### 이벤트 (이벤트 진행 · 사진·게시글 · 경품 지급)
- 이벤트 진행은 카드 목록이다. 만들기부터 띄우기, 진행, 마감, 내리기까지 이 화면의 창에서 이어진다. 퀴즈만 따로 진행하는 화면은 없다.
- 이벤트 하나의 배경·글자·돌림판은 그 카드의 ⋯ › 「화면 꾸미기」에서 바꾼다. 고르는 칸은 왼쪽, 실제와 같은 그림은 오른쪽이고, 읽히지 않는 색은 보기로 내놓지 않는다. 행사 설정의 「화면 꾸미기」는 행사 전체에 함께 쓰는 것이다.
- 카드에는 지금 할 일 버튼 하나(화면에 띄우기 → 계속 진행 → 결과 보기)와 ⋯가 있다. 어느 화면에 나오는지 카드에 적는다.
- **라이브 화면**은 모든 TV에 지금 나오는 것을 한 창에서 본다. 연결한 TV가 있으면 제목 옆에 버튼이 있고, 누르면 메뉴 없는 새 창이 뜬다. 어두운 바탕에 TV만 크게, 아래 왼쪽에 TV 이름, 오른쪽에 나오는 것의 이름이다. 창에 모두 들어가는 가장 큰 크기로 저절로 놓인다. 끊긴 TV는 빨간 테두리와 까닭으로 보이고, 끊긴 수가 오른쪽 위에 있다. 보기만 한다: 버튼을 두지 않는다. 휴대폰에서는 한 줄에 하나씩이고, 한 화면에 다 들어가지 않으면 끊긴 TV가 맨 위다.
- 직접 꾸민 화면은 시작 틀을 고르거나, 가지고 있는 PPT·PDF·그림을 올려 만든다. 올린 파일은 화면이 될 그림을 모두 보여 준 뒤에 만든다.
- 고르거나 미리 보는 것만으로 시작하거나 대형 화면에 띄우지 않는다. 결과와 정답은 보이겠다고 누른 뒤에만 나온다.
- 사진·게시글은 참가자가 올린 것을 보고 승인하거나 숨긴다. 승인한 것이 어디에 나오는지 목록 위에 한 줄로 말한다. 경품 지급은 「티켓 QR 찍기」로 받을 경품을 찾거나, 받을 사람 줄에서 「수령 처리」를 누른다. 업체가 당첨됐으면 받을 사람부터 정한다.

### 부스 설정 (부스 · 부스 지도 · 완주 경품)
- 부스는 이름 → 인증 방식 → 확인으로 만들고, 운영 시간·수량·이용권은 고치기에서 하나씩 정한다. 이용권은 없음·증가·감소로만 부른다.
- 부스 지도는 배치도를 올리고 그림을 눌러 위치를 정한다. 「게시」해야 참가자 휴대폰에 나오고, 무엇이 나오는 중인지 설명 줄이 말한다.
- 완주 경품은 스위치로 켜고 끈다.

### 결과 보고서 (보고서 · 현장 사진 · 통계)
- 보고서는 16장 슬라이드를 기본으로 하고 글상자·사진·도형을 자유롭게 옮긴다. 대형 화면 장면도 같은 편집기다. 글상자는 글과 글자 크기를 따라 스스로 커지고 작아지며, 손으로 정한 너비는 지킨다. 제목은 보고서 줄에서 바로 고친다. 만든 뒤 숫자가 달라졌으면 위에서 한 번 알린다.
- 기본 슬라이드의 모양은 MAI Partners 고정이고 내보내기는 PDF뿐이다.
- 「슬라이드 추가」는 가지고 있는 PPT·그림을 올릴지, 빈 슬라이드나 틀을 고를지 먼저 묻는다. PPT의 글은 글상자로 들어가 바로 고치고, 나머지는 그 쪽의 그림이 된다. 지금 슬라이드를 통째로 바꿔도 저장하기 전에는 되돌린다.
- 현장 사진은 8개 구역과 사진 목록이다. 구역에 맞는 슬라이드에 처음부터 올라가 있고, 사람이 뺀 사진은 다시 넣지 않는다.
- 통계는 기간을 골라 신청과 입장 숫자를 본다. 막대를 누르면 그날을 시간대별로 본다.
- 행사 마감과 보관은 보고서의 ⋯ 안에 있다.

### 행사 설정
- 다섯 줄이다: 행사 이름·날짜, 화면 꾸미기, 일정, 행사장 정보, 공지사항. 줄마다 지금 값을 한 줄로 보이고 버튼 하나가 창이나 화면을 연다.
- 날짜를 바꾸면 함께 바뀐 것(일정, 티켓을 쓸 수 있는 날, 문자 예약)을 목록으로 보인다.
- 공지사항은 목록이다. 쓰면 바로 「어느 화면에 띄울까요?」를 묻고, 참가자 휴대폰은 늘 고른 상태다.
- 화면 꾸미기는 창에서 배너·색·문구를 하나씩 바꾼다. 더 자세히 바꾸는 화면은 `/page`이고, 그 화면만 초안 저장과 게시를 나눈다.

### 고객사·팀·권한
- 한 줄짜리 목록과 개수 탭이다. 줄을 누르면 가운데 창에서 상세를 보고 고친다. 고객사 추가와 팀원 초대는 하나씩 묻는다.
- 솔라피 연결 정보는 「팀·권한 › 연동·활동」에서 넣고, 저장한 비밀값은 다시 보이지 않는다.

## 11. 참가자·대형 화면

- **참가자 홈**은 그림 한 장, 행사 이름과 날짜, 한 줄에 하나씩인 네 줄(모바일 티켓 · 행사 안내 · 공지사항 · 프로그램), 현장 문의뿐이다. 다른 카드를 덧붙이지 않고, 글자로 그림을 가리지 않는다.
- **안쪽 화면의 위쪽**은 ←와 화면 이름 한 줄이 전부다(`AttendeeTopBar`). 배너와 행사 이름을 되풀이하지 않는다. 20자가 넘는 이름은 내용과 함께 올라간다.
- **행사 안내**에 시간표·타임테이블 이미지·장소가 있고, **프로그램**에는 이벤트만 있다. 이벤트는 한 줄에 하나씩, 이름과 지금 할 수 있는 일을 적고, 내가 이미 마친 것은 그렇게 적는다(「돌렸습니다」). 아래 메뉴는 홈 · 행사 안내 · 프로그램 · 내 티켓이다.
- **진행 중 알림**은 화면 아래쪽의 검은 한 줄이다. 한 번 연 알림은 다시 나오지 않는다(문제가 이어지는 퀴즈는 진행하는 동안 남는다). 같은 말을 이미 하는 프로그램 화면, QR을 보여 주는 티켓 화면, 적던 일이 있는 신청 화면에는 두지 않는다.
- **행사 사진**은 승인한 사진을 한 화면에 한 장씩 옆으로 넘기고, 몇 번째인지는 숫자가 아니라 점으로 보인다. 사진 아래 가운데에 올린 사람과 설명이 오고, 점의 자리는 설명 길이에 따라 움직이지 않는다. 누르면 사진 전체가 보인다. 올리기는 제목 줄의 ⋯에 있다.
- **룰렛**은 화면 전체가 「화면 꾸미기」에서 고른 바탕이고 돌림판과 버튼 하나다. 경품 이름은 돌림판 안에 적고, 하나라도 들어가지 않으면 번호를 적고 아래에 한 줄에 하나씩 적는다. 대형 화면도 같은 돌림판이고 화면 높이를 채운다. 결과는 제목이 있던 자리에 크게 나와 다른 것을 밀지 않는다.
- **결과 창**(`ResultWindow`)은 참가자 화면에서 저절로 뜨는 하나뿐인 창이다. 룰렛은 돌림판이 멈춘 뒤에, 추첨은 행사장 화면이 이름을 말한 다음 당첨된 사람의 휴대폰에만 뜬다. 어느 이벤트에서 무엇을 받았는지와 받는 방법을 말하고, 버튼은 「내 티켓 QR 보기」 하나와 「닫기」다. 저절로 뜨는 창이라 바깥을 눌러서는 닫히지 않는다. 닫은 것은 그 휴대폰에서 다시 뜨지 않는다. 신청처럼 적던 일이 있는 화면에서는 그 화면을 떠난 뒤에 뜬다.
- 누를 수 없는 아래 버튼은 흐리게 하지 않는다. 까닭(「이미 돌렸습니다」)이 읽혀야 한다.
- **신청**은 한 화면에 질문 하나다. 위에 진행 막대가 있고, 선택 항목에는 「건너뛰기」가 있다. 신청 정보는 티켓 안에 있다.
- **티켓**은 행사가 끝나면 입장권이 아니라 기록으로 보인다.
- **대형 화면**에는 운영자용 안내나 버튼이 나오지 않는다. 룰렛의 「돌리기」는 관객에게 보이는 장면의 일부이고, 추첨의 「돌리기」·「멈추기」와 전체화면 버튼은 마우스를 움직이거나 화면을 만진 동안에만 작게 나온다. 연결이 끊기면 마지막 화면을 유지하고 작은 한 줄로 알린다. 정답은 공개한 뒤에만 보인다.
- 콘솔에서 정한 값과 진행 단계가 참가자 휴대폰·대형 화면·티켓·메시지·보고서에 똑같이 나온다.
- 스태프 전용 화면(`/staff`)은 동결 상태이고 새 입구를 만들지 않는다. 2026-12-02 보류: 스태프 전용 입구는 MVP 밖, 입장·퇴장은 콘솔 「입장·퇴장」으로.

## 12. 아직 화면이 따라오지 못한 곳

2026-12-29에 확인했다. 옮기면 이 표에서 지운다.

| 규칙 | 남은 곳 |
|---|---|
| 하나씩 묻기 (4번) | 메뉴에 없는 옛 이벤트 화면(`/programs`, `/draws`, `/live`). 저장해 둔 주소로만 열린다 |
| 모서리 10·16 (6번) | `--radius-medium`(12)을 쓰는 작은 안쪽 상자(TV 주소, 사진 미리보기, 자리 표시)와 로그인 화면 |
