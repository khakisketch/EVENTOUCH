# EVENTOUCH

행사대행사를 위한 한국어 행사 운영 SaaS입니다. 신청부터 입장, 현장 이벤트, 결과 보고서까지 한곳에서 처리합니다. 운영 콘솔, 현장 스태프, 참가자 웹과 공개 전광판을 하나의 Next.js 앱과 API로 제공합니다.

```mermaid
flowchart LR
  C["운영 콘솔<br/>만들고 실행"] --> P["참가자 휴대폰<br/>티켓 · 안내 · 참여"]
  C --> S["행사장 대형 화면<br/>공지 · 퀴즈 · 추첨"]
  P -->|"QR 입장 · 응답 · 스탬프"| C
  C --> R["결과 보고서<br/>슬라이드 · PDF"]
```

## 화면으로 보기

아래 화면은 모두 가상의 행사와 가상의 참가자로 찍었습니다.

### 1. 참가자 휴대폰

앱을 설치하지 않고 링크로 엽니다. 홈에는 네 칸만 있고, 나머지는 한 번 눌러 들어갑니다.

| 홈 | 모바일 티켓 | 행사 안내 | 프로그램 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screens/attendee-home.png" alt="참가자 홈: 모바일 티켓, 행사 안내, 공지사항, 프로그램 네 칸" width="200"> | <img src="docs/screens/attendee-ticket.png" alt="입장 QR이 있는 모바일 티켓" width="200"> | <img src="docs/screens/attendee-guide.png" alt="날짜, 장소와 시간표" width="200"> | <img src="docs/screens/attendee-program.png" alt="행사에서 진행 중인 이벤트 목록" width="200"> |
| 시작 시간, 입장 상태, 새 소식, 진행 중인 이벤트 수 | 입장과 퇴장에 같은 QR 사용 | 날짜 · 시간 · 장소 · 시간표 | 지금 참여할 수 있는 이벤트부터 |

| 투표·퀴즈 참여 | 스탬프 투어 |
| :---: | :---: |
| <img src="docs/screens/attendee-vote.png" alt="보기 하나를 골라 투표하는 화면" width="200"> | <img src="docs/screens/attendee-stamp.png" alt="부스별 스탬프 칸과 이용권 잔액" width="200"> |
| 보기를 고르고 제출 | 부스에 정한 1인 이용 횟수만큼 스탬프 칸이 생기고, 이용권은 증가 · 감소로 표시 |

### 2. 운영 콘솔

**행사 홈.** 입장 인원, 승인 대기, 지금 할 일, 오늘의 일정을 한 화면에서 봅니다.

<img src="docs/screens/console-home.png" alt="누적 입장, 신청, 지금 할 일이 보이는 행사 홈">

**참가자 리스트.** 신청 상태와 출입 상태를 거르고, 여러 명을 골라 메시지를 보냅니다. 연락처는 가려서 보여 줍니다.

<img src="docs/screens/console-participants.png" alt="참가자 명단과 상태별 거르기">

**입장·퇴장.** 스캐너로 티켓 QR을 찍거나, 참가자가 데스크 안내판 QR을 찍으면 바로 나타납니다.

<img src="docs/screens/console-entry.png" alt="입장 받는 중 화면과 최근 처리 목록">

**문자·알림톡 보내기.** 「메시지 보내기」를 누르면 무엇으로, 어떤 내용을, 누구에게, 언제 보낼지 하나씩 묻습니다. 마지막에 받는 사람과 받는 사람이 볼 글을 보여 주고 한 번 더 묻습니다.

<img src="docs/screens/console-compose.png" alt="받는 사람, 보낼 때, 받는 사람이 볼 글을 보여 주고 마지막으로 묻는 창">

**라이브 이벤트 현황.** 추첨, 투표, 퀴즈, Q&A, 만족도, 전광판 장면이 카드로 모입니다. 카드를 누르고 띄울 화면을 고르면 실행됩니다. 발표 화면, 로비 TV, 참가자 휴대폰을 함께 고를 수 있습니다.

<img src="docs/screens/console-live.png" alt="이벤트 카드가 모인 라이브 이벤트 현황">

<img src="docs/screens/console-launch.png" alt="퀴즈를 띄울 화면을 고르는 팝업">

**부스와 QR 안내판.** 부스마다 1인 이용 횟수와 이용권 증가 · 감소를 정합니다. 안내판은 PNG로 저장하거나 바로 인쇄합니다.

<img src="docs/screens/console-booth-qr.png" alt="PNG 저장과 인쇄하기 버튼이 있는 부스 QR 안내판">

**페이지 꾸미기.** 참가자 화면을 휴대폰 미리보기로 보면서 고치고, 검토한 뒤 게시합니다.

<img src="docs/screens/console-page.png" alt="휴대폰 미리보기가 있는 페이지 꾸미기">

**결과 보고서.** 행사 집계로 채워진 슬라이드 16장에서 시작해 글, 사진, 배치를 고치고 PDF로 내보냅니다.

<img src="docs/screens/console-report.png" alt="결과 보고서 슬라이드 편집기">

### 3. 행사장 대형 화면

공지, 퀴즈, 추첨, 투표 결과를 주소 하나로 띄웁니다. 화면을 여러 대 두고 서로 다른 내용을 보여 줄 수도 있습니다.

<img src="docs/screens/stage-screen.png" alt="대형 화면에 띄운 공지">

## 시작

Node.js 24와 프로젝트 전용 PostgreSQL을 준비한 뒤:

```bash
npm run setup
npm run build
npm start
```

개발 서버는 `npm run dev`입니다. DB·최초 관리자 설정과 컨테이너 실행은 [배포 안내](docs/DEPLOY.md)를 따릅니다. 테스트 서버(`develop`)와 운영 서버(`main`)로 나눈 배포 흐름은 [테스트 서버와 운영 서버](docs/DEPLOY.md#테스트-서버와-운영-서버)에 있습니다. 운영 비밀번호·고객 데이터·검증 증거를 저장소에 두지 마세요.

## 검증

직렬 DB 통합 테스트에는 별도의 loopback 테스트 데이터베이스를 `EVENTOUCH_TEST_DATABASE_URL`로 지정합니다. 누락된 DB 설정은 통과로 보지 않습니다(DB 테스트는 건너뛰거나 실패하고, `npm test`는 건너뜀이 있으면 실패로 끝납니다). 브라우저 감사에는 빌드와 Chromium이 필요합니다. `npm run`으로 현재 제공하는 검증 명령을 확인하고, 결과는 해당 테스트·CI 실행 기록에서 확인하세요.

자동 검증은 실기기·Safari·스크린리더 실청취·실발송·고객 수용·운영 배포를 입증하지 않습니다. 실기기 확인에는 [확인 목록](scripts/device-checklist.md)을 사용하고, 운영 수용 기록은 `ops/acceptance.example.json`을 기준으로 저장소 밖에 작성합니다.

## 정본

- [제품 경계](PRODUCT.md) · [고객 요구·미확정 범위](docs/CONTRACT-SCOPE.md)
- [인증·권한·데이터 계약](docs/ARCHITECTURE.md)
- [배포·백업·복구](docs/DEPLOY.md) · [외부 연동·실발송](docs/INTEGRATIONS.md)
- [UX 계약](UX-CONTRACT.md) · [디자인 입력](DESIGN.md) · [디자인 결정 기록](docs/design-decisions.md)
- 프로젝트 작업 원칙: [AGENTS.md](AGENTS.md)
