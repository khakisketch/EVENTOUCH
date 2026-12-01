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
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.025em"
  title:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 650
    lineHeight: 1.35
  console-headline:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.035em"
  console-headline-mobile:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.035em"
  console-section-title:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 650
    lineHeight: 1.4
  console-context:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
  body:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "-0.006em"
  label:
    fontFamily: "'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Segoe UI', 'Malgun Gothic', system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 650
    lineHeight: 1.4
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  card: "18px"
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
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.brand-pressed}"
    textColor: "{colors.on-brand-hover}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.danger}"
    rounded: "{rounded.lg}"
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
    rounded: "{rounded.lg}"
    padding: "8px 12px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.side-muted}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  nav-item-active:
    backgroundColor: "{colors.side-active}"
    textColor: "{colors.side-text}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  ledger-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "0"
    padding: "12px 0"
  feedback-error:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    rounded: "{rounded.lg}"
    padding: "12px 16px"
  feedback-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    rounded: "{rounded.lg}"
    padding: "12px 16px"
  status-chip:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
---

# EVENTOUCH design direction

The YAML frontmatter is the design-tool input; `apps/web/app/tokens.css` is the runtime token source. Keep those inputs aligned when token values change.

Use a light, calm operations-service vocabulary with restrained orange accents as a reference. The console's ink command rail contrasts with the white workspace; mobile navigation and account popovers use legible dark text on white. A screen's task, role, current user request, and feedback determine its structure and density; this reference does not prescribe a shared layout for every screen. A pattern proven on one screen is a reference, not a rollout mandate — do not propagate one screen's accent, density, or card treatment to all surfaces.

Preserve EVENTOUCH's Korean-language identity and customer-approved banners and published attendee styles. Do not flatten event-specific content into shared defaults. Keep keyboard access, focus, readable status, and recovery visible. Check real device behavior with [the device checklist](scripts/device-checklist.md).

Stable interaction and data-safety behavior belongs in [UX-CONTRACT.md](UX-CONTRACT.md); proposal-specific acceptance belongs in [docs/CONTRACT-SCOPE.md](docs/CONTRACT-SCOPE.md).

## Action role rules (read before any UI work)

The owner's recurring complaint is a screen full of identical white bordered buttons and boxes. Astryx templates and the "Badge = counts only" rule in `apps/web/AGENTS.md` describe structure and token use; they do not decide visual role. Visual role follows this table, which wins on conflict.

| Role | Variant | Use | Limit |
|---|---|---|---|
| Main action | `primary` (orange) | The one thing the operator must do on this screen or step | One per screen or dialog section |
| Supporting action | `secondary` (white, bordered) | Real alternatives of similar weight | Never the default for everything |
| Utility / disclosure | `ghost` (text, no box) | Show/hide, reset, filters, "more", contextual navigation | Keep a 44px touch target |
| Destructive | `destructive` | Cancel, delete, withdraw | Always behind a confirm |
| Status | chip with color plus shape | Stage, readiness, counts with context | Not a button |
| Row data | ledger row | Lists of records | Not card-wrapped lists |

**Primary colour is one rule** (2026-11-20): a main action is the deep orange `--action-primary` (`--brand-hover`, #C7441C) with white `--action-primary-ink` text (4.92:1, AA); its hover and pressed state is `--action-primary-pressed` (`--brand-pressed`, 6.39:1). `ProductButton`, `ProductLink` and the Astryx theme (`--color-accent`, `--color-on-accent`) already resolve to that pair (a primary `ProductButton` gets its hover from `product-ui.css`, because Astryx's own 5% dark overlay is too faint to read as a state), and login, password reset, account email, invite, the global `.button-primary` and the runtime-recovery action read the same tokens. The lighter `--brand` fill with `--on-brand` ink is not a primary-button colour; it is only for badges and marks, and for the same primary on a **dark face** (the landing hero and the staff column), where `--action-primary-on-dark` / `--action-primary-on-dark-ink` keep the bright fill that the deep orange (3.8:1 on `--stage`) cannot. `auth-entry.module.css` sizes the account submits but never repaints a primary one (it only keeps the white hairline look of a secondary submit).

Every `ProductButton` states its role with `variant`; the `button-*` legacy classes are not a role. When a screen has more than a few secondary buttons, ask which are really utilities and move them to `ghost`. `tests/web-button-roles.test.cjs` holds the per-file secondary ceiling.

## 운영 현황 확정 구성

The owner approved this composition on 2026-11-13 and reopened it on 2026-11-19, choosing "readiness before the event, an entry board during it" from the mockup `design-review/overview-redesign.html` (C and A; `EventOverview.tsx`, `event-overview-board.module.css`). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-event-overview-priority.test.cjs` ("approved overview design stays locked") guards it.

- Before the event (운영 준비·준비 중): the top is one readiness board. A ring shows done/total of five items (참가 접수, 현장 준비, 프로그램 일정, 참가자 페이지, 안내 발송), a one-line headline says how many required items remain before the next stage (only 접수 and, from 운영 준비, 현장 준비 are required; the rest are marked 선택), and four count chips (신청, 참가 확정, 승인 대기, 정원 대비) link to the roster. The stage band keeps its "진행 단계 설정" ghost link. Below it, one check card per item (완료 green, 필요 warm, 선택 neutral) with its own link. The work queue no longer repeats 접수 or 현장 준비.
- During the event (진행 중): the top is a dark entry card (누적 입장 at 84px, the rate in an orange pill, a light bar, "현장 운영 열기" as the page's one primary, and the single legend with "명단 보기" on a white foot) beside four KPI cards (신청, 참가 확정, 승인 대기, 확정자 중 미입장; the last two turn warm when above zero). The finished stages keep the earlier summary until their own pass.
- The board is a single column that stretches across the page (`boardLayout`), so the old named grid areas stay only for the finished stages.

- Reopened 2026-12-01 (owner: MVP 운영 단순화, 메뉴 8개): the screen is named 개요 (was 운영 현황) in the menu and as its title; the composition below is unchanged. The one field link of the page (the live card's primary and the metrics section's action) is 「현장 관리 열기」 to `/operations`; nothing on the overview links to 현장 모드, and the 최근 출입 and readiness links say 현장 관리. The schedule card stays read-only.
- Header: one stage pill. Intake state and D-day read as plain text, not chips.
- 기간 분석 (owner decision 2026-11-18, option A): the collapsible period block is gone. The bottom of the page keeps one line (today's applications and entries, last-7-day applications, "기간 분석 보기 →"); the analysis itself is its own screen in the 결과 group (`analysis/PeriodAnalysisWorkspace.tsx`): period buttons (오늘·어제·최근 7일·행사 전체·직접 선택), three totals, one bar chart, a daily table, and a "집계 기준" note behind a button. The date inputs appear only under 직접 선택. (Recomposed 2026-11-20; see 기간 분석 확정 구성.)
- Phone header (owner decision 2026-11-18, superseded 2026-12-01 below): the open-page link and copy are icons on the title row, and the check time (prefix dropped) sits at the right end of the stage row, so the header stays three rows tall instead of adding an action row under it.
- Entry progress (finished summary): the bar and the rate are ink, not orange. Below the bar sit one legend (입장 / 확정자 중 미입장) and one "명단 보기" link. The live card and the finished summary share the legend block. The default basis lives in the bar's accessible name; visible basis copy appears only during cancellation review. Archived events link to the confirmed roster.
- One primary per page. During live, "현장 운영 열기" owns it and the task queue adds none. Archived pages have none.
- Utilities are ghost or plain text links: the stage band's "진행 단계 설정" and the readiness card links. Nothing in the board is a white box with a boxed button.
- An empty schedule slot keeps the height of its sibling card.
- 최근 출입 is a timeline: time, then a rail dot (in = green, out = ink outline, other = muted), then details.
- Reopened 2026-11-19 (stage decks): below the stage board the page splits by stage, and every block is a card. Before the event: the schedule (wide) beside a 신청 흐름 card (오늘·어제·최근 7일 신청 tiles), with no empty entry log for managers. During the event: the schedule and the 신청·입장 흐름 card on the left, the live entry feed (avatar, name, 입장/퇴장 pill, desk · time ago) on the right. After the event: the close status is one card, and 최종 요약 opens with a final entry-rate ring. Schedule cues are bordered rows with a large time, and the current cue is ink.
- Reopened 2026-11-20 (디자인 시스템 적용): the one big number stays the entry count in the dark live card; the other live figures (신청, 참가 확정, 승인 대기, 확정자 중 미입장) are one white list of rows (`ListRow` with the count at the end and a `StatusPill` for 승인 대기), not four more cards. The preparation checks are one white list (status pill 완료·필요·선택 first, the go-to link last) instead of five cards. 최근 입퇴장 rows are `ListRow` + `ConsoleAvatar` + `StatusPill` (입장 green); the schedule and 신청 흐름 cards keep their composition. The stage pill is the shared `StatusPill` (live = orange tint with a dot, 운영 준비 = info, 종료 = ink). The unreachable metric-card grid was deleted. Empty and unreadable states are `ConsoleEmptyState`.
- Reopened 2026-11-27 (owner: 화살표가 너무 많고 아래 영역이 쓸모없다, 일정이 한눈에 안 보인다; mockup "운영 현황 개선 시안"): before the event the top is two cards side by side. The readiness card holds the stage steps (기획·운영 준비·진행 중·종료 as dots, the current one ringed; no "현재 → 다음" sentence), the required ring, the headline and sub line, one secondary "진행 중으로 전환" when the go-live conditions hold, and the five-row checklist (dot 완료 green · 필요 amber · 선택 hollow; the whole row is the link and the destination name sits muted at the end). The count card holds 신청 as the one big number with 정원 and an ink capacity bar, three small tiles (참가 확정 · 승인 대기 amber above zero · 대기자), and a 14-day signup bar chart (today in ink) with "오늘 신청 · 최근 7일 신청" and "기간 분석 보기". 누적 입장/미입장 move to the live board. 지금 할 일 before the event is an amber exception strip above the board, shown only when it adds something (승인 대기, 발송 확인, 취소 기록, 대기자, 참여 콘텐츠); the go-live row is gone because the board owns it. On both board stages the schedule is one time bar card (`OverviewTimeline.tsx`): one row per program day (event day plus later days, up to four), programs placed by real time, the event hours dashed, "HH:MM 이후 일정 없음" after the last program, today's current program orange-outlined with an orange now-line, and one full-text line under the bars (진행 중 … N분 남음, or 다음 …). Phones get the same data as a time-ordered list. During the event the 신청·입장 흐름 card becomes one line under the board and the entry feed follows the time bar. No arrow glyphs anywhere on the overview (links say where they go). Superseded here: the stage band link, the separate 행사 준비 확인 section, the 현재·다음 일정 rail, the 신청 흐름 tiles and the "명단 보기 →"/"기간 분석 보기 →" arrows. Finished stages are unchanged.
- Reopened 2026-11-24 (owner: 경품 대기 한 줄, 링 필수 기준): two changes, nothing else on the screen moves. (1) While live, 경품 지급 대기 joins the 지금 할 일 list as one row ("경품 지급 대기 M건" + a ghost link "경품 지급 →" to `/rewards`; only when the 경품 feature is on and the user can manage the event, and the count is `countRewardAttention().waiting`, the same bucket 현장 모드 shows as `rewardsWaiting`, so both screens match). When it is the only item the section becomes one amber line (`--warning-soft` fill, `--warning-line` border) titled "지금 할 일 N" (N = items); with other items it is a row in the existing list; with none the green "지금 확인할 운영 항목이 없습니다." line stays. No new primary. (2) The readiness ring counts required items only: centre "0 /1 필수", accessible name "필수 항목 1개 중 0개 완료, 선택 항목 4개 중 0개 완료", and the sub line reads "필수 0/1 · 선택 0/4. 선택 항목은 나중에 해도 됩니다." Required is unchanged (접수; from 운영 준비 also 현장 준비), the rest is 선택, and the check cards (완료·필요·선택) are as before. The earlier "ring shows done/total of five items" line above is superseded by this one.

- Reopened 2026-11-29 (owner: 운영 현황부터 기존 구도 유지하면서 압축): same composition, less empty height, so 지금 할 일 and the schedule title reach a 1366x650 body. During the event the dark card drops its second 진행 중 chip (the header's stage pill is the only one; the event day reads "오늘" there) and the white foot with the 입장/미입장 legend and "명단 보기" (the number is the card, the roster links are the 참가 확정 and 미입장 rows); the 집계 기준 note stays when cancellations need review. "누적 입장" shares a row with 현장 모드 열기. The four rows are dense with the short hint on the title line (it wraps naturally when narrow). On wide screens the stage pill, intake state and D-day join the event-meta line; phones keep their rows. Preparation keeps both cards and every item; its check rows take the same inline hint and the board gap is one step tighter. Text sizes and 44px targets are unchanged. Supersedes the live "single legend with 명단 보기 on a white foot" line above. The schedule card's one-line "진행 중 … N분 남음" / "다음 …" moved from under the time bar into the card head (same data and choice, one copy): beside the title on wide screens, under it on phones where it wraps; nothing is shown when no timed program is current or upcoming.

Reopened 2026-11-29 (owner: 진행 중 카드 입장률 기준): while the event is live the dark card divides by 참가 확정, the same figure 현장 모드 shows, so one 누적 입장 reads the same on both screens (22 / 참가 확정 58명 · 38%). The foot line names the basis and keeps the other counts as one muted sentence: "참가 확정 기준 · 신청 70명 · 승인 대기 8명 · 대기 명단 4명" ("참가 확정 기준 · 취소 기록 확인 필요 인원 포함 · …" while cancellations need review). The four rows, the roster links and the finished-stage summary are unchanged; the final 입장률 and the report snapshot keep the 신청 기준 definition. `tests/web-event-home-contract.test.cjs` pins both denominators.

Reopened 2026-12-01 (owner: 빈 상태 정리): 승인 대기 행은 0명이면 상태 알약 없이 숫자만 보이고, 1명 이상일 때만 "검토 필요" 알약이 붙는다. 지금 할 일이 없을 때의 초록 줄은 작은 체크와 한 줄 문구만 있는 얇은 줄이고, 빈 최근 출입은 점선 박스 없이 카드 안의 muted 한 줄이다. 일정 카드의 형제 높이 유지는 그대로다.

Reopened 2026-12-01 (owner: 불필요한 머리·카드 옆 목록 제거, 이름 일관성): (1) The overview header has no breadcrumb, no event-date line and, on wide screens, no visible title; it is one slim row with the stage pill, intake state and D-day on the left and "자동 확인 HH:MM" + refresh on the right. The "참가자 페이지 열기" link and the link-copy icon are gone (sharing lives in the 참가자 화면 → 행사 안내 QR window); this supersedes the 2026-11-18 phone-header line above. (1b) While the event is live the overview shows no header row on wide screens at all: the stage pill, intake state, D-day and check time are told elsewhere on the page (phones keep the row). Before and after the event the slim row stays because D-day and intake state still matter there. (2) During the event the dark entry card stands alone at full width, and its foot speaks only for exceptions (cancellation review, waiting approvals as a link, waitlist) and disappears when there are none; the "오늘 신청 · 오늘 입장 · 최근 7일 신청" line with 기간 분석 보기 is gone from the live board (기간 분석 is reached from 결과 보고서): the four KPI rows (신청, 참가 확정, 승인 대기, 확정자 중 미입장) beside it are removed because the card foot already states those counts and 승인 대기 stays in 지금 할 일. (3) During the event, from 1101px up, 행사 일정 (wide, 1.8fr) and 최근 출입 (1fr) sit side by side and share one height; below 1101px they stack, and the time bar keeps its full width when stacked. 최근 출입 shows a "출입 관리" link instead of the "N건" count (the count stays only for assigned-desk viewers). (4) The menu page formerly called 입장 관리 is now **출입 관리**, because it handles both entry and exit and matches 최근 출입 and 출입 기록; the consent text "신청·입장 관리 시스템 운영" is a system description and is unchanged.

Reopened 2026-12-02 (owner: 진행 단계 칩 제거; checklist `docs/design-decisions.md` D1–D3, E1–E4): (1) The overview header carries no stage chip and no stage or intake menu; the stage is read in the event picker (rail card), and changing it stays in 행사 설정 and the close flow with their confirmations and permissions. The header's left side is two read-only `StatusPill`s: the intake state (접수 중 `ok`, the other intake wordings neutral, always with a dot) and D-day ("오늘" / "D-10", neutral, no dot, tooltip "일정 표시이며 단계는 자동 변경되지 않습니다."); nothing in them is pressable, so they have no arrow. (2) The only pill that still opens a menu is the 참가자 화면 publish-state chip (게시 상태 popover); every menu pill is drawn by `StatusMenuPill`: a `StatusPill` with the chevron inside its right end, the surrounding button is the one 44px target, and the button adds no side padding so pill gaps are the header's one 8px gap. (3) The live entry card's foot says only "취소 기록 확인 필요 인원 포함" while a cancellation review is pending and is otherwise absent; waiting approvals stay in 「지금 할 일」, and no waitlist, desk count or last-entry line fills the card. (4) A stand-alone action link on its own line is brand-text, bold, `text-decoration: none`, with an arrow (› or ↗) spaced by `gap: var(--s1)`; sentence links, popover items and ghost buttons are unchanged. This supersedes the stage-pill, stage/intake-menu and foot-line statements in the 2026-11-20, 2026-11-29 and 2026-12-01 overview paragraphs above (the "Header: one stage pill" line, "On wide screens the stage pill, intake state and D-day join the event-meta line", the foot line with waiting approvals and waitlist, and "the stage pill, intake state and D-day on the left").

Reopened 2026-12-02 (owner: 진행 중 「지금 할 일」 정리; checklist `docs/design-decisions.md` F1–F4): only while the event is live, 「지금 할 일」 under the entry card is a white band with a hairline above and the title alone (no "N가지", no gray card, no amber lone-row line). Each task is one full-row ghost link in `ConsoleTaskQueue` (`variant="live-overview"`): ink label with the count told once ("신청 3명 검토", "질문 3개 확인", "경품 2건 지급"), the shared `ChevronRightIcon` in brand text at the end, a muted one-line note only where it carries a decision (취소 기록, 대기 명단 좌석, 발송 예약 복구, Q&A 내역, 경품 확인 사유). On desktop the rows sit side by side (`repeat(auto-fill, minmax(min(100%, 280px), 1fr))`, so one or two tasks keep their column width and the arrow stays beside its text) and wrap rather than hide; on phones they stack as 44px+ rows with a hairline between. Task conditions, order and destinations are those of the list in `EventOverview.tsx`; nothing here writes. With nothing to do the existing thin green line reads 「지금 확인할 항목 없음」; when 참가자 or 참여 프로그램 data could not be read, a warning notice (`--warning-soft`, `!` mark) appears under the rows, or alone when there are none, and is never the green line (a 경품 read failure is not covered: the server normalizes a malformed rewards list to [], so it cannot be told apart from "none" in today's response). Other stages, other `ConsoleTaskQueue` users and the "no arrow glyphs" line above (2026-11-27) are unchanged for them; this one chevron is the live task row's affordance, as the roster link's › is for 명단 보기. Supersedes the lone 경품 지급 대기 amber line of 2026-11-24 and the "N가지" count beside the live heading.

Reopened 2026-12-02 (owner: 개요의 행사 일정·최근 출입 정리; checklist `docs/design-decisions.md` G1–G6): (1) On the two board stages (운영 준비, 진행 중) 「행사 일정」 draws the time bar only when today is one of the drawn days (`OverviewTimeline.tsx`: bar, now line, "지금 진행 중" summary and the day-cap note stay as before). Otherwise, whether before the event or live on a distant event day, it is a dated list (`ScheduleList`): a head "12.12 토 · D-10", then one row per program with time, title and place (two lines on narrow widths), only the next row heavy, programs without a time as "시간 미정" rows, and the existing four-day cap with its "다른 행사일 N일 더 있음" note; the list keeps the accessible name "12.12 일정 N개". The bar's "N시 이후 일정 없음" caption is not used in the list, phones use this same list, and the empty hint "등록된 프로그램이 없습니다. 일정 추가" is unchanged. (2) The gray "다음 …" chip is gone: the next program is one plain line under the head that starts with the time ("다음 · 1.16 10:00 개회 및 기조 발표 · 대강당"), absent when nothing is next; the tinted "진행 중" line of today is unchanged. 「일정 관리」 is the D3 link (brand text, bold, › , 44px target) to the same `/content`. (3) 「최근 출입」 with zero records is one thin line (`recentCompact`, hairline above, no card): the title, "· 아직 기록이 없습니다", for managers the D3 link 「현장 관리 ›」 to `/operations`, and the existing refresh button (its accessible name is kept; the canvas still hides it because the header refreshes). The assigned-desk view has the title 「배정 데스크 최근 출입」, the last-refresh time and no link. Unreadable records keep their own error state, never the empty line; one or more records keep the list card as before. No sentence repeats 「현장 관리」, and preparing managers still get no line. This supersedes the 2026-11-27 time-bar sentence about "HH:MM 이후 일정 없음" and the phone-only list, the 2026-11-29 "다음 …" head line, and the 2026-12-01 empty 최근 출입 line inside the card.

## 기간 분석 확정 구성

Reopened 2026-11-20 (owner: 기간 분석이 다른 화면과 다르게 조잡하고 미완성 같다). The screen (`analysis/PeriodAnalysisWorkspace.tsx`, `PeriodCharts.tsx`, `lib/period-analysis.ts`) now speaks the 운영 현황 board language. Definitions, copy and the table contract (`tests/web-event-overview-range.test.cjs`, `scripts/web-period-analysis-audit.cjs`) are unchanged; only composition moved. This section wins over the one-line description of the analysis screen in 운영 현황 확정 구성.

- Period picker: one rounded segmented control (오늘·어제·최근 7일·행사 전체·직접 선택), ink for the chosen segment, native radios, 44px targets. The date range and day count sit at the right. Date inputs open in a soft panel only under 직접 선택.
- Summary row: a dark hero card (기간 고유 입장 at 84px) beside two white cards (신청, 일별 입장 합). Each card repeats the chart color as a dot (신청 = ink, 입장 = success). Orange is never a data color; its one use is the 입장률 pill on the hero.
- Comparison only where the data backs it: the equal-length span right before the period, recounted with the same definitions (▲/▼ with words, percent only when the earlier value is above zero, nothing when both are 0). 오늘 is unfinished, so it shows 어제 하루 as a plain reference with no change. 행사 전체 has no earlier span and shows 입장률 (고유 입장 ÷ 신청) instead, only when that ratio is sound (not clamped, 입장 not above 신청).
- Daily chart card: native SVG grouped bars (ink 신청, success 입장), dotted grid with round axis steps, date labels thinned to fit, hover/tap readout of one day, peak day by default. `role="img"` with the full numeric label; the 일별 기록 table below carries the same values and keeps the zero-day toggle. 집계 기준 is a ghost disclosure. A period with no records says so inside the chart instead of drawing nothing.
- Breakdown cards from loaded data only: 시간대별 입장 (first entry hour per person per day, so the bars add up to 일별 입장 합) and 소속별 신청 (top 5, 그 외, 소속 미기재). Both have a dashed empty state.
- One column on phones, no horizontal overflow at 320/390, reduced motion respected. All colors are tokens.

Reopened 2026-11-20 (디자인 시스템 적용, C1): the screen keeps its definitions, copy and table contract. Composition: one big number only (기간 고유 입장 as the shared `StatCard`) with its comparison or 입장률 (`StatusPill` live, the one orange accent); 신청 and 일별 입장 합 became side figures beside it (`data-metric` kept); the daily chart is a flat `ConsoleSection heading="rule"`; 시간대별 입장 · 소속별 신청 · 일별 기록 are secondary tabs (`role="tablist"`, the table sits in the last tab). Empty charts use `ConsoleEmptyState`. The dark hero card and boxed chart cards are gone; weights are 400/600/800 and sizes/radii are tokens.
- Reopened 2026-11-20 (공용 부품 보강): 세부 보기 탭은 지역 구현이 아니라 `CountTabs mode="tablist"`(`fit="fill"`, id `period-tab-*`, `aria-controls` `period-panel-*`)이고, 큰 숫자는 값 span을 키우던 방식 대신 `StatCard size="hero"`(`--text-stage`)다. `data-metric="unique"`와 탭 이름은 그대로다.

## 참가자 명단 확정 구성

The owner approved this composition on 2026-11-13 (`apps/web/app/console/events/[id]/participants/ParticipantList.tsx`, option A "조용한 명단"). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-participant-roster-presets.test.cjs` guards it.

- One flat ledger: no card box around the controls or the list. Hairlines divide; the header row and pagination share the page surface.
- Reopened 2026-11-19 (owner picked 시안 A): the status views are a four-card funnel (전체 · 승인 대기 · 참가 확정 · 확정자 중 미입장). Each card is still the filter, shows a large count and a bar of its share of 전체. The chosen card is ink-outlined; amber marks only 승인 대기 when it is above zero; no orange.
- Search carries a magnifier, the filter control a filter icon (solid ink when filters are active), 내보내기 (renamed from 명단 도구 on 2026-11-19) and 명단 가져오기 are outlined pills. Rows start with an initial avatar tinted by status. The ink selection bar keeps one solid forward action (승인/확정), outlines the rest with icons, and marks 신청 취소 as quiet-destructive.
- Reopened 2026-11-20 (owner: the docked column wrecked the table): person details open in an overlay side sheet (the shared drawer: scrim, right edge about 460px on desktop, bottom sheet on phones) over the full-width table, which never reflows. The sheet header steps through the filtered, sorted roster (이전/다음, Up/Down, "n / N"). Order inside: avatar, name, 소속 · masked phone, status pill and entry state; the one primary 승인/확정 for PENDING and WAITLIST; sections (연락처·이메일 with the 형식 확인 필요 flag, 출입, 정보 수집 동의, 네임택); then the hairline action list instead of wrapped pill buttons.
- "참가자 추가" is the only orange action. 명단 가져오기, 내보내기 and pagination are ghost.
- The scope action "필터 결과 전체 N명 선택" lives only inside the ink selection bar, so no caption row sits above the list.
- A whole row opens the detail dialog; a chevron replaces the "상세" text. Checkbox, "승인" and other inline buttons never trigger it. "승인" appears only on PENDING and WAITLIST rows.
- Mobile rows are two lines: name, then company, group and presence. The phone number stays in the detail dialog.

- 2026-11-19 data entry: 소속 in add/edit suggests the spellings already used in this event and offers a one-tap fix when a new name looks like a well-used one (삼상전자 → 삼성전자); nothing is changed on its own. A malformed email from an import is kept and flagged "이메일 확인 필요" on the row and in the details.
- Reopened 2026-11-20 (owner: 카드 띠도 개수 탭으로): 카드 띠 → 개수 탭. The four-card funnel is one row of count tabs (전체 · 승인 대기 · 참가 확정 · 확정자 중 미입장) with the same filter setters; the amber badge is 승인 대기 only, and phones show the same row (the native picker is gone). Shared component `console-ui/CountTabs` (segmented control, pill count badges, ink fill when chosen, amber badge only for waiting work, scrolls inside its own box on phones). Big-number cards and rings stay only on 운영 현황, 현장 모드, 결과 보고서 and 기간 분석.
- Reopened 2026-11-20 (디자인 시스템 적용): rows use `ConsoleAvatar` and `StatusPill` (승인 대기 amber, 대기 명단 info, 참가 확정 green, 신청 취소 red). Rows waiting for approval carry an amber edge and a light amber tint, so the queue stands out in the full list; they are not re-ordered (a row that moves away under the pointer while approving, selecting or paging is worse than a tint), and the 승인 대기 tab is the queue view. The sheet's avatar and status are the same components; empty and filtered-out states are `ConsoleEmptyState`. Selectors, accessible names, ids, approval flow, 이메일 확인 필요 and the 소속 suggestion are unchanged.
- Reopened 2026-11-24 (owner: 현장 등록 직후 입장 처리): an operator can admit a person from the console. The sheet gets one block directly under the status pill (above the hairline action list): for an 참가 확정 person who is not inside yet during a LIVE event it is the sheet's only primary, "입장 처리" (accessible name "{이름} 입장 처리"), with "○○ 데스크에서 처리" beside it as small text when one entry desk is open, or a small desk select (remembered per event in the tab) when several are. A person already inside shows one line, "입장함 · 시각 · 데스크", and no button; otherwise one muted line says why not (행사가 진행 중이 아님, 승인 대기, 열린 입장 데스크 없음 with a link to 입장·스태프). Cancelled and erased people show nothing. After a door registration (현장 등록) in a LIVE event, the "등록했습니다" notice carries a secondary "바로 입장 처리" in the same line; it is never primary, so the toolbar's 참가자 추가 and the sheet stay the only orange actions. It uses the existing `check.scan` command by participant id (no staff assignment); the server owns every rule and its sentence is shown with what to do next. A lost answer is only re-checked with the same command id. No exit, bulk entry or list change.
- Reopened 2026-11-25 (owner: 참가자 상세 시각 정리): 신청 정보·출입·동의 are bordered cards; the actions are a two-column grid of cards with the status select across both columns (superseded 2026-11-28, owner chose A in `design-review/review-20261128-before-after.html`: back to the 2026-11-20 hairline list; the sheet has at most one primary (승인/확정, 입장 처리, or 출입 상태 확인 with a one-line reason), 신청 정보 수정 · 티켓 재발급 · 경품 등록 are 48px ghost rows, the rare 확인 후 퇴장 기록 · 참가 취소 기록 확인 · 이 정보로 새 참가자 등록 fold into 「더 보기」, and the status select sits under the list). Outside the live stage the entry block shows nothing (the "행사가 진행 중일 때…" line is gone; other reasons stay). 개인정보 삭제 is one quiet button at the bottom of the sheet without heading or explanation; the explanation and the typed-name check stay in the confirm dialog.

Reopened 2026-12-01 (owner): 명단 행의 이니셜 아바타를 없애고(상세 시트의 큰 아바타는 유지) 행 높이를 48px로 줄였다. 이름 아래 소속 두 줄, 44px 작업 버튼, 행 전체 클릭과 chevron은 그대로다. 위의 행 앞 이니셜 아바타 설명은 이 줄로 대체된다.

Reopened 2026-12-01 (owner: 불필요한 머리·중복 문구 제거): the 참가자 명단 has no header strip (the intake-state pill stays on 운영 현황; the rail-named header collapses), no standing "전체 N명(취소 포함) · 조회 HH:MM:SS" line and no bottom pager on a single page. The 전체 tab carries the total ("취소 포함" lives in its tooltip and accessible name); a result count "N명 / 전체 M명(취소 포함)" shows at the end of the tab row only while a search or filter is active. 새로고침 is an icon button at the left of the toolbar actions (a menu item inside ⋯ on phones); the last check time is only its tooltip. 이전·다음·"검색창으로 올라가기" and the skip link to them render only with more than one page. A tab with a zero count (승인 대기, 취소된 신청 …) keeps its place but draws no number; 승인 대기 still gets its amber badge when above zero. The toolbar, tabs and list sit closer together. This supersedes the earlier line that the roster header also shows the intake menu.

## 현장 사진 확정 구성

The owner approved this composition on 2026-11-14 (`apps/web/app/console/events/[id]/photos/`, option A with a Google-Photos-style gallery). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-photos-composition.test.cjs` guards it. This is the agency's own evidence archive (8 shooting sections, per-section ZIP), separate from attendee photos.

- Top: total photos and an 8-segment coverage bar ("8구간 중 N구간") with the empty sections named in amber. Below it the 8 sections are tiles that show a cover photo (dashed with a "비어 있음" note when empty); one pressed tile group picks the section on every width (no mobile-only select).
- The gallery is justified rows (`EvidenceGallery.tsx`, `planRows`): every row has the same height and every photo keeps its own ratio (no crop, no letterbox); the last row keeps the target height and a lone panorama is capped. Stored `width`/`height` lay the rows out first; a photo with no stored size holds a 4:3 slot. Phone portrait JPEGs carry an EXIF rotation flag: since 2026-11-18 the server reads it at upload (`server/image-metadata.js`, Orientation 5-8 swaps the stored width and height; a damaged EXIF block is ignored), so new uploads are stored at the size the browser shows. Photos stored earlier are not rewritten, so the gallery still lets the ratio the browser really shows replace the stored one when an image loads.
- A photo is a button that opens a viewer drawer (`ConsoleDialog presentation="drawer"`): large photo, 이전/다음 (and arrow keys), file name and time, 원본 다운로드, 보관 구간 변경, 보관함에서 제외, each behind the existing confirmation. After a move or removal the viewer shows the neighbour or closes.
- "사진 올리기" is the one orange action; "＋ 사진 추가" ends the gallery; dropping files anywhere on the gallery works. Upload preview, upload history and retry notices keep their existing places and rules.

Reopened 2026-11-19 (owner: 얇은 선·작은 회색 글씨). 구성은 그대로, 표현만 보강했다. 이 항목이 위 설명과 다르면 이 항목이 우선한다.
- 구간 현황은 옅은 회색 요약 띠(48px 합계 + 12px 8칸 막대 + 비어 있는 구간 이름)다. 구간 타일의 장수는 표지 사진 위 알약 칩(선택된 구간은 잉크 채움, 빈 구간은 앰버 "비어 있음")이고 선택된 타일은 잉크 3px 외곽선이다.
- 갤러리 머리는 24px 구간 이름과 헤어라인, ZIP 다운로드는 잉크 외곽선 알약, 업로드 안내문은 한 덩어리의 정보 상자다. 사진 모서리는 더 둥글다.

Reopened 2026-11-20 (디자인 시스템 적용, C1): composition unchanged. The coverage band is flat (hairline, no grey box) with one bar segment per section, and a section with no photos is amber everywhere it appears (bar segment, dashed tile, `StatusPill` 비어 있음). Empty gallery uses `ConsoleEmptyState`. `evidence-photos.module.css` was rewritten without the dead pre-redesign rules and uses only tokens (weights 400/600/800, `--text-*`, `--r-*`).

Reopened 2026-12-01 (owner: 불필요한 머리·중복 문구 제거): 현장 사진에서 "참가자 사진과 별도로 보관합니다." 줄, 요약 줄 오른쪽의 빈 구간 이름 나열(구간 타일의 "비어 있음"이 같은 말을 한다), 업로드 안내 상자를 없앴다. 형식·용량 안내는 빈 구간 상자 안의 한 줄("‘사진 선택’으로 고르거나 여기에 끌어 놓으세요 · PNG, JPG, WebP · 장당 8MB 이하")로 옮기고, 사진이 있을 때는 "사진 추가" 타일의 title과 스크린 리더용 설명(`evidence-photo-file-guidance`, sr-only)이, ZIP 한도는 ZIP 다운로드 링크의 title이 말한다. 합계·8칸 막대·구간 타일과 확정 구성은 그대로다.

## 감사 개선 (2026-11-26)

Reopened 2026-11-26 (owner: 감사에서 찾은 항목 모두 개선). Where this differs from a block below, this block wins.

- Console menu (superseded 2026-12-01 by the flat 메뉴 8개 list; 출입 관리 is now 현장 관리): 출입 관리 leads the 당일 group, before 현장 모드; the landing preview draws a shorter rail (no 추첨·투표; the landing visuals are locked). Menu search offers 기간 분석. Links name a destination by its menu label (참가자 화면, 참여 이벤트, 추첨·투표, 경품 지급, 참가자 명단). The dead "서비스 연동 · 준비 중" item is gone.
- Settings: one "참가자 문의처가 없습니다" warning in every verification mode; where phone recovery is unavailable it says a guest who loses a ticket has no one to ask. The 보관 confirmation states that edits, messages and report corrections lock for good.
- Staff and 출입 관리: an expired sign-in shows "다시 로그인" (new tab, typed input kept). Pending, waitlisted and unpaid scans read as needs-confirmation with who to ask; an exit for someone already out reads as information. On a re-entry card an event lead gets "이번 한 번 재입장" with a required reason; staff are told to ask the lead.
- 현장 모드: 누적 입장 over approved people, 지금 안에 by the desk's rule, and 도착 대기 counting what the desks list.
- 행사장 화면: guests never read operator instructions or press buttons; a lost connection is one small line over the last good frame.
- 참가자: recovery says to check the applying number and shows the contact in every mode; the ticket says plainly whether re-entry is possible (amber when the desk decides); fees are "confirmed by the organizer", never paid in the product; approval and waitlist results are said to appear on the ticket screen; arrival moves focus to its result.

## 경품 지급 현황 확정 구성

The owner approved this composition on 2026-11-14 (`apps/web/app/console/events/[id]/rewards/`, option V1). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-rewards-composition.test.cjs` guards it. This is the operator oversight list (blocked prizes, missing recipients, uncertain outcomes); handing a prize to a person at the venue belongs to the staff exit desk.

- One bordered summary card: a progress ring (지급 완료 / 취소 제외 전체) and three tinted status tiles (확인 필요 red, 지급 대기 amber, 수령 완료 green). Tiles filter the list; underline tabs with counts carry the same filter. Search appears only when there are more than 8 prizes or a query.
- The ledger reads by urgency: 확인 필요 → 지급 대기 → 완료·취소. A row leads with the recipient's initial in a circle (a dashed "?" while a company win has no recipient); a small corner badge carries the state by shape (alert, clock, check, x). Reasons are icon pills (수령자 지정 필요, 참가 취소, 연결 필요, 지급 실패), the method is an icon.
- 수령 처리 is an ink pill on clean 지급 대기 rows only; a blocked prize shows its reason and a soft link (추첨에서 수령자 지정, 참가자 명단에서 확인) instead. 경품 취소 sits in the expanded row, behind the existing confirmation.
- The page title and rail label are "경품 지급 현황" (owner decision 2026-11-18, renamed from "경품 수령" because this is an oversight screen, not the handout desk). The in-page list region is named "경품 지급 목록" so the heading and region never share a name. 수령 처리 stays the name of the action.
- 운영 현황 shows one quiet task-queue row, "경품 확인 필요 N건", only while the 경품 feature is on and the count is above zero. It is appended after the other rows so it never takes the single orange action, and it links here. The count comes from the same `lib/reward-status.ts` rule as this screen. The 운영 현황 composition otherwise does not change.

Reopened 2026-11-19 (owner: 얇은 선·작은 글씨·필터가 다른 버튼과 같아 보임). 구성(요약 카드 → 긴급도 순 원장)은 그대로, 표현을 보강했다. 이 항목이 위 설명과 다르면 이 항목이 우선한다.
- 상태 타일은 큰 숫자(40px)와 전체(취소 제외) 대비 비율 막대를 가진다. 선택하면 같은 색 외곽선, 0건이면 회색.
- 상태 탭의 건수는 알약 칩이고 선택된 탭의 칩은 잉크 채움이다. 검색창은 돋보기 글리프가 있는 둥근 입력이다.
- 그룹 제목은 상태색 원형 마크, 굵은 제목, 오른쪽 큰 건수와 상태색 2px 밑줄이다. 행은 헤어라인으로 나뉘고 경품명이 18px로 커졌다.
- Reopened 2026-11-20 (owner: 카드 띠도 개수 탭으로): 카드 띠 → 개수 탭. The progress ring and the three status tiles are replaced by one row of count tabs (전체 · 확인 필요 · 지급 대기 · 수령 완료; 확인 필요 and 지급 대기 amber) with a quiet "지급 완료 n / m" text; the urgency-grouped ledger below is unchanged. Shared component `console-ui/CountTabs` (segmented control, pill count badges, ink fill when chosen, amber badge only for waiting work, scrolls inside its own box on phones). Big-number cards and rings stay only on 운영 현황, 현장 모드, 결과 보고서 and 기간 분석.

Reopened 2026-11-20 (디자인 시스템 적용, C1): 지급 대기 (and 확인 필요) lead; 완료·취소 is folded (`details`, opens by itself while the 수령 완료 tab or a search is active). Rows are the shared `ListRow` + `ConsoleAvatar` (tone by state) + `StatusPill`; the row action (수령 처리 / 참가자 명단에서 확인 / 추첨에서 수령자 지정) sits beside the row and 경품 취소 moves behind a 상세 disclosure button under the row (`aria-expanded`). Empty states use `ConsoleEmptyState`; groups use `ConsoleSection heading="rule"`. Confirms, recovery and write locks are unchanged.

Reopened 2026-12-01 (owner: 불필요한 머리 제거): 등록된 경품이 없으면 머리의 "참가자 명단" ghost 링크를 그리지 않아 머리가 레일 이름 규칙대로 접힌다(빈 상태 안의 "참가자 명단 열기"가 같은 길이다). 경품이 있을 때의 머리와 목록은 그대로다.

## 추첨·투표 확정 구성

The owner approved this composition on 2026-11-14 (`apps/web/app/console/events/[id]/draws/`, "미리보기 무대"). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-draws-composition.test.cjs` guards it.

- One stage card, then a flat picker ("무대 선택") of the four jobs: each stage draw program, 순위 투표, 모바일 룰렛, 럭키번호. No jump tabs, no stack of section panels. Pressing a row swaps the card; `#draws-vote`, `#draws-roulette`, `#draws-lucky` and `#draw-program-<id>` select that item.
- The card's top is a preview of what the audience really sees: stage draws show the venue-screen scene (violet and gold, from `screen/[slug]/draw-stage.module.css`); vote, roulette and lucky show the attendee phone card. The preview (`StagePreview.tsx`) is a decorative redraw: it loads nothing, runs nothing and must be updated when the real screens change. The venue screen has no vote, roulette or lucky scene today, so those use the phone.
- Under the preview: facts (state kicker, name, one meta line, big number and gauge) on the left, actions on the right. The single orange action is the run button ("N명 추첨 실행") beside a large stepper; 무대 터치 실행 is secondary; 결과 공개 is a switch; 설정 수정, 운영 시작·종료·다시 열기 are ghost.
- Program create/edit settings open in a dialog (`추첨 프로그램 만들기` in the page header); vote, roulette and lucky settings stay as their existing forms folded under the card. Every blocker line, confirmation, recovery notice and permission lock is unchanged.

Reopened 2026-11-19 (owner: 같은 흰 버튼·얇은 선, 무대 선택이 화면 맨 아래). 이 항목이 위 설명과 다르면 이 항목이 우선한다.
- "무대 선택"이 카드 위로 올라왔다: 잡 하나가 아이콘·이름·진행 막대·큰 숫자를 가진 카드이고 선택된 카드는 잉크 2px 외곽선이다. 폰에서는 옆으로 스크롤한다. 카드를 누르면 아래 무대 카드가 바뀌는 동작과 앵커(`#draws-vote` 등)는 그대로.
- 1200px 이상에서는 무대 카드가 왼쪽 청중 화면 미리보기(스크롤 시 고정)와 오른쪽 "지금 할 일"로 나뉜다. 실행 영역은 옅은 회색 패널 안에 있고 실행 버튼이 유일한 오렌지다.
- 실행 전제·무대 터치 전제는 흰 버튼 모양이 아니라 앰버 왼쪽 띠 알림이고, 연결 링크는 밑줄 텍스트다. 당첨자는 잉크 원 순번과 함께 카드 행으로 보인다.

Reopened 2026-11-20 (owner: 미리보기가 평평한 상자라 별로, 모바일 껍데기 시뮬레이션으로). 이 항목이 위 설명과 다르면 이 항목이 우선한다.
- Every console preview is drawn inside one shared device simulator (`console-ui/DeviceFrame.tsx`): a phone (bezel, side keys, dynamic island, status bar, home indicator), a venue screen (thin bezel, stand, floor shadow) or a tablet. The content is laid out at the device's real CSS size (390px, 1280x720) and the whole device is scaled to its host, so the preview reads like the real page. Chrome is `aria-hidden`; the content keeps its own semantics. Here the board scene is the 16:9 screen and vote, roulette and lucky are the phone, on a quiet desk behind the device.

Reopened 2026-11-20 (참여 이벤트 통합; the menu "추첨·투표" merged into 참여 이벤트). 이 항목이 위 설명과 다르면 이 항목이 우선한다.
- The draws screen is no longer a rail menu: the rail lights 참여 이벤트 here, and every stage draw, 순위 투표, 룰렛 and 럭키번호 is also a row of the one event list. This screen stays at `/draws` as the stage where a draw-type event is run (실행, 무대 터치, 결과 공개, winners, settings).
- The header carries a back link "‹ 참여 프로그램" above the title (reopened 2026-12-01, 공통 부분 일관성; was a ghost link at the header right). The heading, `pageId="draws"`, `#draws-vote` / `#draws-roulette` / `#draws-lucky` / `#draw-program-<id>` selection and every confirmation, blocker line and permission lock are unchanged; the event list links into them.
- Reopened 2026-11-20 (디자인 시스템 적용): 무대 상태는 `StatusPill`, 빈 상태는 `ConsoleEmptyState`, 당첨자는 "당첨자 n/m명" 알약이 달린 순번 카드로 실행 영역 바로 뒤에 둔다. 모바일(≤768px)은 사실→실행 버튼→당첨자→청중 화면 미리보기 순으로 읽고(미리보기 `order: 3`), 데스크톱은 좌측 미리보기·우측 실행의 확정 구성을 유지한다. 선택 카드는 모바일에서 "아이콘+개수/이름/막대"로 쌓는다. 설정(투표·룰렛·럭키·프로그램)은 계속 접힘이나 대화창이다. CSS는 `--text-*`·`--fw-*`(400/600/800)·`--r-*` 토큰만 쓰고, 청중 화면 시뮬레이터(전광판 1280×720, 폰 390px) 안의 실제 기기 px만 남긴다.
- Reopened 2026-11-20 (공용 부품 보강): `:global(.product-action) { min-height: 44px }` 반복은 공용 `.product-action`(product-ui.css의 44px 바닥)과 같아 지웠다. 56px 스테퍼처럼 값이 다른 것만 `:is([data-product-action], [data-action-variant])`로 남았다. 참여 이벤트·경품·현장 사진·신청 항목·메시지·참가자 페이지 화면도 같은 정리를 했다.
- Reopened 2026-11-24 (owner: 다음 할 일 카드; 시안 G, 카드 모양은 시안 H). 이 항목이 위 설명과 다르면 이 항목이 우선한다. 아무것도 설정하지 않았을 때도 "다음에 뭘 할지"가 보이고, 설정이 끝나면 지금처럼 카드→실행으로 이어진다.
  - "무대 선택" 카드는 아이콘 타일(`ProgramTypeIcon`), 이름, 한 줄 사실, 개수·진행 막대(있을 때만), 현재 상태 알약(공용 `StatusPill`)과 **다음 한 걸음 버튼 하나**(흰 secondary, 없는 상태도 있다)다. 카드 전체가 선택 영역이고 버튼만 따로 눌린다. 버튼은 그 카드를 고르고 기존 설정(접힌 폼)·확인 대화창으로 이동·포커스할 뿐 직접 쓰지 않으며 새 쓰기 경로가 없다. 선택 카드는 잉크 2px 외곽선, 폰(≤768px)에서는 2열이고 알약 아래에 전폭 버튼이 쌓인다.
  - 다음 할 일 매핑(`DrawsWorkspace.tsx`의 `votePill`·`rouletteNext`·`programStep` 등; 쓰기 권한이 없거나 보관된 행사, 기능이 꺼진 도구는 버튼 없음):

    | 도구 | 상태(알약) | 다음 한 걸음 버튼 | 가는 곳 |
    |---|---|---|---|
    | 순위 투표 | 팀이 선택 수보다 적고 마감·투표 0 (팀 0 포함: **팀 등록 필요**) | 팀 등록하기 | "투표 팀 등록" 접힘을 열고 팀 이름 칸에 포커스 |
    | 순위 투표 | 팀 충분·마감·투표 0 (준비됨) | 투표 열기 | "투표 설정"을 열고 투표 상태를 "운영 중"으로 골라 둔 채 포커스(저장은 직접) |
    | 순위 투표 | 진행 중 / 마감(투표가 들어옴) | 없음 | 상태가 이미 정해졌다 |
    | 모바일 룰렛 | 저장된 경품 0 (설정 전) | 경품 설정하기 | "룰렛 운영 설정"을 열고 첫 경품 이름에 포커스 |
    | 모바일 룰렛 | 경품 있음·비공개 (준비됨) | 공개하기 | 같은 설정에서 운영 상태를 "운영 중"으로 골라 둔 채 포커스(저장 시 기존 확인) |
    | 모바일 룰렛 | 진행 중 / 마감 | 없음 | |
    | 럭키번호 사전 배정 | 번호 미배정이 남음 (배정 전 / 일부 배정) | 번호 배정하기 | "승인 참가자 전체 선택" 체크에 포커스(실행은 기존 일괄 배정 확인) |
    | 럭키번호 사전 배정 | 승인 참가자 없음 / 배정 완료 | 없음 | |
    | 추첨 프로그램 | 준비 (준비됨) | 운영 시작하기 | 카드를 고르고 기존 "운영 시작" 확인 대화창 |
    | 추첨 프로그램 | 운영 중인데 결과 비공개 (공개 필요) | 결과 공개하기 | 카드를 고르고 결과 공개 스위치와 같은 경로(당첨 0이면 먼저 "공개 허용" 확인) |
    | 추첨 프로그램 | 진행 중 / 마감 / 완료 | 없음 | 실행은 아래 큰 영역의 "N명 추첨 실행" |

  - 보여 줄 내용이 없는 도구(팀 0인 투표, 저장된 경품 0인 룰렛, 번호가 하나도 없는 럭키번호)는 청중 미리보기 자리에 점선 "빈 폰"("고른 카드의 객석 화면이 여기에 나와요")을 두고, 오른쪽에 상태 알약·이름·한 문장·**그 도구의 다음 할 일 오렌지 버튼**을 둔다. 폼(설정 접힘)은 그 아래에 그대로 있다. 내용이 있으면 이전 확정 구성(청중 미리보기 + "지금 할 일", 실행, 무대 터치, 결과 공개, 당첨자)이다. 태블릿(769–1199px)도 폰 왼쪽·버튼 오른쪽을 지키고, 폰(≤768px)에서는 버튼과 문장이 먼저, 작은 점선 폰이 뒤, 설정이 마지막이며 버튼은 전폭 56px이다.
  - 기본 선택은 "다음 할 일이 가장 급한 카드"다: 운영 중인 추첨 프로그램, 없으면 다음 한 걸음이 있는 첫 카드, 없으면 첫 카드. 팀 0인 투표가 마감 상태라는 이유로 "투표하기" 미리보기를 보이지 않는다(표시만 "팀 등록 필요"로 말하고 저장 값은 그대로).
  - 주황은 하나: 선택 카드의 큰 영역에서 내용이 없을 때는 빈 폰 옆 다음 할 일 버튼, 실행 가능할 때는 "N명 추첨 실행"이다. 카드 안 버튼·헤더("참여 이벤트" ghost 링크, "추첨 프로그램 만들기" secondary)·무대 터치는 흰색 이하이고, 빈 폰 버튼이 보이는 동안 같은 화면의 접힌 폼 버튼(룰렛 설정 저장, 번호 일괄 배정)은 secondary로 내려간다.
  - 파란 안내 줄("공개 상태로 전환한 무대만 여기에 연결할 수 있습니다")은 없앴다. 같은 안내(추첨 무대는 참여 이벤트에서 만들고 공개하면 여기서 실행한다, 링크 "참여 이벤트에서 추첨 무대를 만들고 공개하세요.")는 추첨 프로그램이 없고 공개된 무대가 없을 때만 면 없는 한 줄로, 빈 폰 옆(내용이 있으면 카드 줄 아래)에 보인다. 행사장 출력·무대 터치 전제 줄, 실행 전제 줄, 앵커(`#draws-vote`·`#draws-roulette`·`#draws-lucky`·`#draw-program-<id>`), 모든 확인·복구·권한 잠금은 그대로다.

- Reopened 2026-11-29 (owner: 운영 흐름 1, 당첨자 부재 시 다시 뽑기; `tests/server-hanwool-experience.test.cjs` and `tests/console-draws-programs-usability.test.cjs` assert it): a winner row carries a ghost 「현장에 없음」 button (쓰기 권한이 있을 때만). The destructive confirmation names the winner and the freed seat; confirming sends `draw.program.cancel-winner` with the reviewed revision. The row stays struck through (「현장에 없음으로 취소」, never deleted), its linked 경품 대기는 함께 취소된다 (수령 완료면 막힌다), quota and meters count the active winners, the auto-closed program reopens for the freed seat (a manual 운영 종료 stays closed), and the same winner is void in the mirrored module history — so the stage and the phones stop showing them while the console keeps the audit row. A cancelled winner stays out of every later redraw pool by id (and by company for COMPANY draws). The existing run primary serves as 「다시 뽑기」; no new primary is added.

Reopened 2026-12-01 (owner: 구조 정리 시안 A안; the rail item is superseded the same day by 메뉴 8개: 추첨·투표 has no rail row and lights 참여 프로그램): 추첨·투표는 당일 그룹의 레일 항목(출입 관리 → 추첨·투표 → 현장 모드)이고 /draws에서 자기 항목이 켜진다. 이미 만든 무대를 실행하는 화면이라 만들기와 공개는 참여 이벤트의 "이벤트 만들기" 한 곳에서만 하고, 머리에는 ghost "참여 이벤트 관리 →"만 둔다. 비어 있는 카드(아직 설정한 것이 없는 도구)만 상태만 보이고 다음 행동은 선택한 상세의 주황 버튼 하나이다. 지금 할 다음 단계가 있는 내용 있는 카드는 현장 속도를 위해 그 버튼을 카드에 그대로 둔다. 모든 카드가 비어 있을 때만 "참여 이벤트에서 만들기" 하나만 있는 빈 상태를 보이고, 그 링크는 상세에 주황 행동이 이미 있으면 주황이 아니다. 참여 이벤트 목록의 추첨·투표·룰렛·럭키번호 행에는 ghost "당일 무대 열기 →"가 있고 목록 아래 추첨·투표 링크는 없다.

## 참여 콘텐츠 확정 구성

The owner approved this composition on 2026-11-14 (`apps/web/app/console/events/[id]/programs/`, review drawer with the merged answer card). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-programs-composition.test.cjs` guards it.

- One flat ledger grouped 진행 중 / 준비 중 / 종료. A row is a type tile (own glyph and tint, state dot on its corner), the name, one quiet line, an optional thin meter (poll shares, quiz rate, Q&A/photo public ratio) and one number. No type or state pills, no per-row hairlines.
- "콘텐츠 만들기" is the only orange action. 시작 / 다시 열기 sit at the row end; 종료 and 편집 live in the expanded row, which shows results inline (no second fold).
- Everything attendees sent that needs a decision (questions without an answer or approval, pending photos and posts) sits behind one amber line, "검토할 것 N", that opens a modal drawer (right edge on wide screens, bottom sheet on phones; `ConsoleDialog presentation="drawer"`). A question needing both counts once. Pending question edits are decided in the content's own list.
- Answer card: asker, question bubble, one reply field with an ink send circle ("답변하고 공개"), quiet "답변만 저장". Questions have no reject action. No nested bordered boxes beyond bubble and field.
- Drawer rows use `review-*` ids; list rows keep `moderation-*`. Recovery banners close the drawer so they are never behind the scrim.
- Search and status tabs appear only for long lists (more than 8) or while a filter is active.

Reopened 2026-11-19 (owner: the screens look plain; improve directly, keep behaviour and the one-orange-action rule):

- Four status cards top the list (진행 중, 준비 중, 종료, 받은 응답; 32px counts, a dot for the state, green number for running). They are read-only; the filter tabs stay for long lists and are a segmented control with an ink-filled choice.
- "검토할 것 N" is an amber-tinted card with the count in heading size and a white "열기" pill; the calm state is a soft band. Group titles carry a count chip (green running, amber preparing).
- Rows get a rounded hover surface, 48px type tiles, an 8px meter and a 24px count. 시작 / 다시 열기 are outlined pills at the row end.

Reopened 2026-11-20 (참여 이벤트 통합; owner approved proposal B in `design-review/onsite-ux-proposal.html`). 이 항목이 위 설명과 다르면 이 항목이 우선한다.
- The menu is "참여 이벤트" (`/programs`): one list of every event. 투표·퀴즈·Q&A·설문·참여 사진·게시판·간단 추첨 and the stage draws, 순위 투표, 룰렛 and 럭키번호 (rows from `DrawEventRow.tsx`, listed only once configured) share the same ledger, search, count tabs and 진행 중 / 준비 중 / 종료 groups. The route `/draws` keeps working for deep links and handoffs.
- A row is a type tile tinted by group (참여형 blue, 추첨형 orange, 미션형 green), the title with one quiet meta line, a 4-segment life cycle (준비 · 진행 · 결과 · 경품), the count and a status pill (진행 중 ink with a green dot, 검토 N amber, 준비 완료 green, 종료 outlined). A segment is lit only by data that exists (configured, run state, results, linked rewards); a type with no reward path draws 경품 dashed as not applicable instead of inventing a state.
- The four status cards are gone: count tabs (전체 · 진행 중 · 준비 중 · 종료, a segmented control with count badges, `StatusTabs.tsx`, swappable for the shared `console-ui` CountTabs) top the list, with 받은 응답 as a quiet number beside them. "검토할 것 N" is a slim amber row that still opens the review drawer.
- "이벤트 만들기" (the one orange action) opens a template chooser grouped 참여형 (투표 · 퀴즈 · Q&A · 설문), 추첨형 (룰렛 · 럭키번호 · 간단 추첨 · 무대 추첨 · 순위 투표) and 미션형 (참여 사진 · 참여 게시판). A module tile opens the existing create dialog with the type preselected; a draw tile opens that item's existing settings on the draws screen (`?new=program` opens 추첨 프로그램 만들기 once). Only types that exist get a tile; 기획안 게임 are a dashed hint line.
- An opened event starts with a 5-step header (문항·설정 준비 → 화면·공개 → 진행 → 결과 → 경품 연결) whose current step comes from real state, followed by the existing editors and results. A draw-type item links "무대에서 진행·당첨 보기" to its `/draws#…` selection; its reward step links to 경품 지급.
- Reopened 2026-11-20 (디자인 시스템 적용): 필터 줄은 공용 `CountTabs`(진행 중 점, 준비 중 amber, 받은 응답은 aside), 행 상태는 공용 `StatusPill`(진행 중 녹색·준비/검토 amber·준비 완료 파랑·종료 회색), 행은 헤어라인으로 나누고 4칸 생명주기 막대와 개수는 유지한다. 필터 결과 없음은 `ConsoleEmptyState`(filtered), 검토 드로어는 `CountTabs`와 `ConsoleAvatar`를 쓴다. 스타일은 토큰만 쓴다(글자 크기·굵기 400/600/800·모서리 3종). 드로어 구성과 단일 주황 행동(이벤트 만들기)은 그대로다.

Reopened 2026-12-01 (owner: 불필요한 머리·중복 문구 제거, 참여 이벤트): the header no longer carries the default "출입 관리" link (the rail has it; a return link appears only when another screen handed over a task) and drops the event-date line on wide screens. The moderation line is shown only while something needs review (its calm text stays as a screen-reader status and focus anchor), "받은 응답 N건" at the end of the tab row shows only above zero, and a status group head ("준비 중 1") appears only when the list really shows more than one group and the selected tab is 전체. 당일 무대 열기 paths are unchanged.

Reopened 2026-12-01 (owner: 별도 현장 모드 보류, 대형 화면 송출은 참여 프로그램에서): the screen is named 참여 프로그램 (the rail name follows with the menu pass) and now holds the one thing 현장 모드 alone could do, putting a program on the venue screen. A running or published row carries a quiet ghost 「대형 화면에 띄우기」, and 「화면에서 내리기」 once it is the output on air, at the row end beside 시작 / 종료 (or the draw link, now named by its job: 「추첨 실행 →」, 「투표 진행 →」, 「룰렛 진행 →」 instead of 「당일 무대 열기 →」). It is a utility, never a second white button and never a second orange: 「이벤트 만들기」 stays the screen's one primary. A row offers it only where the 현장 모드 picker would (published poll, a quiz taking answers or revealed, a Q&A with its own approved question, a draw or stage draw with a published result, the photo wall with an approved photo); the stage draw puts its own newest result up. Above the list one line says 「대형 화면: 〈what is on〉」 with 「화면에서 내리기」 when something is on and 「대형 화면 열기」 (`/screen/[slug]`, a new window); with the 행사장 화면 feature off the line says so and links to 행사 설정. Accounts without display.set write access, archived events and a screen waiting on an unconfirmed write see no button. The command is the same `display.set` body with the same receipt and recovery as every other write here, and approving a photo offers the button in the success note instead of a link to 현장 모드. The way back from a handoff without a named origin is 「개요로」. The separate 현장 모드 control room is parked, not deleted (route and code stay). `tests/web-programs-screen-output.test.cjs` holds it.

## 공지·안내 확정 구성

The owner approved this composition on 2026-11-14 (`apps/web/app/console/events/[id]/content/`, option C: an always-on attendee phone). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-content-composition.test.cjs` guards it. This is where notices, the schedule and the venue guide that attendees read are written; draft, publish review and unpublish rules are unchanged.

- Every attendee-facing authoring screen keeps a live phone beside the work. Here the phone is the page's one framed object (`ContentPhonePreview.tsx`, sticky on wide screens; "크게 보기" and, on narrow screens, "폰으로 보기" open a full-view stage on a dark scrim, fitted to the room, and on a real phone the screen fills the viewport edge to edge with no frame; there is no bottom sheet). Its tabs (홈 · 공지 · 일정 · 장소) follow the active tab and can look at any screen. It is laid out at a real 390px phone width and scaled as a whole.
- The phone reads the published 참가자 페이지 design: 홈 is the real `AttendeeHomeLanding` (background, banner, menu order), 일정 uses the public program timeline and its date filter. 공지 and 장소 share the public event page’s presentation styles. It shows what attendees see (published items) plus the item being edited, drawn from the live draft and outlined; an unpublished edit says "게시 전 · 초안 미리보기"; a section hidden in 참가자 페이지 says so. "바꾸기" links to 참가자 페이지.
- Ink tabs 공지 · 일정 · 장소 안내 (the schedule tab was "프로그램 일정", which collided with 참여 콘텐츠) over one flat ledger per type: state dot (green 게시 중, amber 수정본 있음, hollow 비공개), title with a one-line summary, quiet meta (★ 고정, PDF, status text). The row opens the editor; rows carry no buttons. Old `#content-notices`, `#content-program`, `#content-venue` links select the matching tab.
- Editors open in place of the ledger (not a modal): a quiet crumb (‹ 공지 / ‹ 일정; pressing the open tab again does the same), the item's title as the heading with its state dot, fields, then actions. The editor stays open after 초안 저장 on the saved item. The one orange action moves between 초안 저장 (unsaved or new) and 게시 검토 (saved with changes); 게시 검토 and 게시 내리기 need a saved draft; 전광판 출력 and 삭제 keep their confirmations. The venue tab is one always-open form.
- The notice body is a rich editor (Tiptap in `RichEditor.tsx`, external library, not hand-built) on a deliberately small schema: bold, italic, bullet and numbered lists, links, pictures. It is stored as Markdown in the existing `body` field (3000 characters including marks), so an old plain-text notice opens and reads unchanged. A picture is an uploaded event file written `![alt](file:<id>)`; phone photos shrink in the browser to the 600KB limit before upload; the server checks every reference is this event's image (6 per notice) and the public file route serves exactly the pictures in published notices. `lib/rich-text.ts` parses the subset to data and `ui/RichText.tsx` renders it with no HTML injection (links only http(s)/mail/phone); the event page and attendee home render it, the venue board shows words only. The 게시 검토 comparison still shows the raw Markdown text.
- The header carries one orange add action for the open tab (공지 작성 / 일정 추가) and hides it while that tab's editor is open.

Reopened 2026-11-19 (owner: the screens look plain; improve directly, keep behaviour and the one-orange-action rule):

- The 공지 / 일정 / 장소 안내 tabs are a segmented pill control (the chosen tab is ink-filled) with the count as a chip, not an underline.
- A ledger row keeps hairlines and the whole-row hit target, but its state dot sits in a 36px tinted circle (green published, amber edited draft, hollow private) and the state word is a tinted pill. 고정 and PDF are small chips. The phone rail is unchanged.

Reopened 2026-11-20 (owner: 미리보기를 모바일 껍데기 시뮬레이션으로):
- The phone is the shared `DeviceFrame` (390px layout scaled to its host; the scrolling screen stays a labelled region). 공지·일정·장소 screens now start with the real `HomeHero` banner and show white cards under quiet section labels like the real event guide; a real phone's full view is still the bare screen with no frame.
- Reopened 2026-11-20 (디자인 시스템 적용): 공지·일정 행은 공용 `ListRow`+`StatusPill`(게시 중=ok, 수정본 있음=wait, 비공개=neutral), 빈 상태는 `ConsoleEmptyState`. 탭은 `CountTabs`와 같은 모양을 `role="tab"` 시맨틱으로 유지한다. 목록 위에 "참가자 폰에는 게시 중 N개만 보입니다" 안내를, 편집기 머리에 상태·저장 전 변경 알약과 폰 미리보기 윤곽선 안내를 둬 편집과 미리보기를 한 흐름으로 묶었다. 폰 미리보기·디자인 연동 구조(C안)는 그대로다. CSS는 글자 크기·모서리·굵기를 토큰으로 정리해 수치 0.
- Reopened 2026-11-20 (참가자 쪽 정리): the phone's 공지·일정·장소 screens are the real guide's own `GuideSection`, `GuideNoticeList` and `GuideVenueCard` inside `AttendeeSurface` with `attendeeLook` (now `lib/attendee-look.ts`), so a white ground gets a1 and any other ground gets a2 exactly as for attendees; the 홈 screen and both 참가자 페이지 phones pass the published 강조색 to the landing. Empty and hidden-section notes are `AttendeeStateMessage`. The 신청 항목 phone wears the same surface. The old copy of the ink algorithm (`readableInk`) is gone; the label of every section was unreadable on a dark ground before.
- Reopened 2026-11-20 (공용 부품 보강): 공지 · 일정 · 장소 안내 탭은 `CountTabs mode="tablist"`(`idPrefix="content-tab-"`, `controls="content-panel"`)다. 지역 탭 CSS와 키보드 처리는 없어졌고 방향키·Home·End는 부품이 맡는다. 장소 탭의 상태 알약은 `StatusPill align="start"`다.

Reopened 2026-12-01 (owner: 불필요한 머리·중복 문구 제거, 행사 안내): the sentence under the tabs ("참가자 폰에는 게시 중 N개만 보입니다 · 임시 저장 N개는 …") is gone because the header chip and each row's pill already say it. The header drops the event-date line on wide screens (the menu has it). The line under the phone is shortened to "참가자 화면 디자인 반영 중 · 바꾸기".

## 참가자 화면 허브 (2026-11-21)

Reopened 2026-11-21 (owner: 참가자 페이지·공지·안내·참여 이벤트 메뉴가 셋이라 업무 효율이 떨어진다; 시안 C안 선택, 화면 안쪽은 바꾸지 않는다). The rail has one item, 참가자 화면. Inside the three screens a frame is added above them (`events/[id]/AttendeeScreenHub.tsx`): a tab row (디자인 = 참가자 페이지 `/page`, 공지·안내 `/content`, 참여 이벤트 `/programs`, shown only for events with a participation feature, like the rail) and a read-only 게시 상태 line (chips from `lib/attendee-screen-status.ts`: 디자인 게시 전 초안·게시본과 다름·게시됨, 공지·안내 게시 전 N건 counting unpublished and edited notices and programs, 참여 이벤트 준비 중·진행 중 N건) with one link to the first tab that still waits. Routes, page metadata and titles (`console-navigation.ts`), permissions, layouts, phone previews, editing, save and publish stay exactly as the three screens confirmed them; the three locks above and the 공지·안내·참여 콘텐츠 sections win for everything inside a tab. Tabs are plain same-tab links, so the console draft guard still asks before an unsaved screen is left. The frame reads `/bootstrap` and refreshes on console freshness events; a failed read hides only the status line. Menu search for 공지·안내 or 참여 이벤트 leads to the tab. Reopened 2026-11-22 (design review): 공지·안내 also counts an unpublished 장소 안내 edit (draft differs from the published copy; only for events with the venue feature), the link opens the 공지·안내 sub-tab that holds the first waiting item (`#content-notices` / `#content-program` / `#content-venue`), and when more waits on other tabs the line says so ("게시 전 N건 · 디자인 M건부터 확인") instead of promising N on a page that shows M. 참여 이벤트 ignores modules and draws of features that are switched off, like the programs page.

Placement (2026-11-21, mobile review): the frame sits directly under the screen title (`ConsolePage` `afterHeader`, forwarded by the three workspaces) instead of above the event link and title, so the screen's own content starts where every other console page starts. At 640px and below the status line is one 44px line ("게시 상태 · 게시 전 N건 확인 →", or "모두 게시됨"); the chips stay on wider screens. In every console page the event link, optional parent link and 다른 행사 switcher share one wrapping row, so a long name moves the switcher to the next line instead of touching or clipping it.

Reopened 2026-12-01 (owner: 구조 정리 시안 A안 "머리 한 줄로 합치기"): 게시 상태는 한 곳에서만 말한다. 제목 옆 칩 하나("게시 전 N건 ▾" / "게시됨", N은 기존 `attendee-screen-status`의 게시 대기 수)가 팝오버로 탭별 상태와 이동 링크를 보이고, 머리 오른쪽 "게시 검토" 하나가 세 탭의 같은 자리에 있다. 주황 주 행동은 화면당 하나라 디자인 탭에서만 게시 검토가 주황이고, 공지 작성·이벤트 만들기가 주황인 두 탭에서는 ghost다(공지·일정 편집기나 항상 열려 있는 장소 폼이 화면에 있는 동안은 편집기 자체의 게시 검토와 겹치지 않게 머리 버튼을 숨기고, 해당 탭에 쓰기 권한이 없으면 머리 버튼을 그리지 않는다). 디자인 탭 머리에는 "초안 저장"(변경 없으면 비활성 ghost, 저장 전 변경이 있으면 secondary라 주황은 여전히 비활성 게시 검토 하나뿐이다)과 "되돌리기 ⋯" 메뉴가 있다. 게시 검토가 비활성인 이유 중 사용자가 해야 할 한 가지(보관된 행사, 최신 상태 확인, 먼저 초안 저장)는 머리 아래 muted 한 줄로 보이고, 게시된 내용과 같아 쓸 게 없는 평상시 이유는 칩("게시됨")이 말한다. 허브의 "게시 상태" 줄, "저장된 초안" 카드, 되돌리기 블록, 머리 배지, 탭 주황 점은 없고 탭에는 대기 건수 배지만 남는다.

Reopened 2026-12-01 (owner: MVP 운영 단순화, 메뉴 8개): 행사 안내 and 참가자 화면 are one rail item, 행사 페이지, with the switch 「안내 내용 | 화면 디자인」 above the two screens (`/content`, `/page`); 참여 프로그램 keeps its own item. The one publish chip beside the title is the same shared model on both screens (the provider reads one bootstrap summary, `attendeeScreenStatuses`), and only one of the two screens is open at a time, so exactly one chip is on screen; its popover names the screens 화면 디자인 · 안내 내용 · 참여 프로그램. The sentence below about the 행사 준비 group is superseded by this and the 콘솔 사이드 레일 entry. The switch is not a row of its own: it rides the header's top row after the chip (`titleSwitch`, 36px segments on wide screens; on phones a full-width row under the event name), so the screen has one pill row (공지 | 일정 | 장소 안내) under the header instead of two. The 현장 관리 switch (입퇴장·데스크 | 경품) is the one exception to the 36px segment: it keeps 44px segments on every pointer (`roomy`, field screens are worked by finger), so its header row is taller than the other screens' (measured at 1440 on a fine pointer: the 현장 관리 track is 52px with 44px segments, the other screens' 44px with 36px; 2026-12-02 H11).

Reopened 2026-12-01 (owner: 메뉴 재편 1단계, 시안 event-structure-20261201 A; superseded by the line above for the menu): the hub's tab row (참가자 화면 · 디자인 · 공지·안내 · 참여 이벤트) is gone. The event menu's 행사 준비 group is 행사 안내 (일정·장소·공지, `/content`), 참여 이벤트 (`/programs`) and 참가자 화면 (`/page`), in the order the work is done, and each page lights its own rail item. 행사 설정 leaves the groups and is the last, group-title-less row of the event menu (`EVENT_PINNED_PAGE_IDS`; `/settings` and `#settings-*` deep links unchanged). The publish-state chip ("게시 전 N건 ▾" / "게시됨") and its popover are shared beside the title of the three pages, and the popover links go to the other pages' own routes; the header 게시 검토 (orange only on 참가자 화면), permission hiding and focus fallback are unchanged, as are the tabs inside a page (공지 / 일정 / 장소). The earlier 2026-12-01 line about tab count badges no longer applies.

## 모바일 사용성 개선 (2026-11-21)

Reopened 2026-11-21 (owner: 모바일 실화면 점검 뒤 시안 선택). Only control placement and navigation aids change; columns, previews, editing, save and publish stay as confirmed. Phones (≤768px) on 참가자 명단: search, 필터 and a ⋯ menu (엑셀·CSV 내보내기 + 명단 가져오기) share one row, 참가자 추가 docks at the bottom of the screen, and the first person starts about 100px higher (`data-console-toolbar` markers on `ConsoleToolbar` let the workbench flatten its slots). 참가자 페이지 레이아웃 선택 (≤640px): one swipeable row of 150px previews with the next card peeking. 모바일 메뉴 서랍: the drawer fits the screen height, drops the 현재 행사 label, and shows a "메뉴 더 보기" cue with a fade while it still scrolls (its order and pinned rows: 콘솔 사이드 레일 확정 구성, 2026-12-01). Navigation links in page-header actions and 양식 CSV 받기 / 참가자 목록으로 on 명단 가져오기 read as bordered 44px buttons (still the ghost role, so the secondary-button ceiling is unchanged).

행사 설정 (2026-11-21, 시안 A + ① + ②): on phones the section list is four status tiles (current value, a status dot, a note such as "확인할 안내 1건"); once they scroll away a chip bar sticks under the top bar, marks the section being read and ends with 맨 위로. 운영 기능 shows its on/off counts, a count per group and "저장 안 된 변경 N개", two tiles per row with "on" as a tinted tile and a dark switch. Switches, the two sticky save rows and what each section saves are unchanged; each save row names its section.

## 참가자 페이지 확정 구성

The owner approved this composition on 2026-11-14 (`apps/web/app/console/events/[id]/page/`, the studio; `apps/web/app/event/[slug]/home/`, the compositions). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-home-layouts.test.cjs` guards it. This is the core product screen for event agencies: they pick how the attendee home looks.

- The attendee home takes one of three compositions (`homeStyle.layout`): 타일형 (default: compact banner, ticket card, square two-column tiles), 포스터형 (tall banner with a quiet bottom scrim, ticket card, menus as round icons) and the photo-first 인스타형 (owner decision 2026-11-18, mockup `home-instagram-options.html` option B): a slim banner, the ticket card, a feed of approved participant photos (one large photo per card with its caption and "이름 · 시각"), then list menus. The first release offers these three only (owner decision 2026-11-19): the typography layout and the poster list-menu shape were retired from the studio, the home and the server. Stored pages are never rewritten: a stored 타이포형 reads, publishes and saves as 타일형, and the stored `menuShape` key is ignored. The feed lists approved photos only (`workspace.photos` of the public projection, newest first, at most the latest 12 with a quiet note when there are more) and only while the 사진 feature is on; a pending or hidden photo, and the agency's private evidence archive (which the public projection never carries), are never shown. A public page with no approved photo reads as the tile home instead of an empty feed, while the console preview keeps the layout and shows where the photos will go. Entries, ticket gating (티켓 필요), group labels, links and the disabled preview are the same in every composition. A menu that needs a ticket and a browser that has none gathers into one quiet row list under a `티켓이 있으면 열려요` heading, below the menus the attendee can use, instead of taking a tile's weight (UX pass 2026-12-01; the three compositions themselves are unchanged, and a ticket holder sees the old arrangement byte for byte).
- The event guide (`/event/<slug>`, reached from the QR and the home's "행사 안내 보기") wears the same published design (owner decision 2026-11-19): the same banner (`HomeHero`: picture, gradient or solid, tone, focus, overlay), the same ground color and ink (`homeSurfaceStyle`), and the layout's own hero, so a layout change in 참가자 페이지 changes the guide too. A photo-first home with no approved photo reads as the tile home here as well. See "참가 신청과 입장 티켓 확정 구성" for the guide's blocks.
- The banner is a picture, a gradient or a solid color (`bannerKind`, `bannerColor`, `bannerColor2`, `bannerAngle`). A color banner picks its own text tone from its colors; a picture follows the chosen tone, focus and readability wash. Existing events read as 타일형 with the picture banner, so their pages change shape (square tiles) when this ships.
- The studio is a live phone (sticky, "크게 보기" opens a full view; on narrow screens the inline phone yields to that view) beside a short flat list: 레이아웃 cards (the real home, scaled, in the event's own colors), 배경 (curated swatches, then a real picker: saturation/brightness field, hue bar, hex, eyedropper where the browser has one, recent colors and colors taken from the banner picture), then four rows (배너, 제목과 문구, 홈 메뉴, 소개와 공개 범위). A row opens in place with a ‹ settings crumb, never a modal, so the phone stays live. Choices that used to be selects are picture cards or segmented controls; public visibility is four switches.
- The one orange action follows the next step: 초안 저장 while there are unsaved changes, 게시 검토 once saved. Save, publish review, conflict recovery, uploads, reset/discard confirmations and permission locks are unchanged. The old jump nav (편집 · 저장·게시 · 미리보기) and the in-form skip link are gone.

Reopened 2026-11-20 (owner: 미리보기를 모바일 껍데기 시뮬레이션으로):
- The editor's home preview (and its "크게 보기" stage) is the shared `DeviceFrame` phone: the home renders at the chosen screen size (320×568, 390×700, 390×844) with a status bar and home indicator, scaled to the column, instead of a squeezed 340px box.
- Reopened 2026-11-20 (디자인 시스템 적용): 페이지 머리와 저장 줄이 하나의 `StatusPill`을 공유한다. 머리의 문구는 aria-live가 아닌 짧은 상태(게시 전 초안·저장 전 변경·게시됨·게시본과 다름·확인 필요)이고, 저장 영역만 live 영역으로 남는다. 저장 영역은 흰 헤어라인 카드, 편집기 CSS는 토큰만 쓴다. 색 선택기의 색상환·슬라이더는 사용자가 고르는 색 자체라 `hsl()` 정지점을 예외로 둔다.

Reopened 2026-12-01 (owner): 홈 타일 구역의 타일 수가 홀수이면 마지막 타일이 두 칸을 차지한다. 높이는 정사각 타일 한 칸과 같고 큰 글씨에서는 글자에 맞춰 늘어난다. 빈 칸을 남기지 않는 용도이며 구역 구성과 아이콘·라벨 정렬은 바뀌지 않는다.

Reopened 2026-12-01 (owner: 불필요한 머리·중복 문구 제거, 참가자 화면): the caption under the phone ("미리보기 메뉴는 작동하지 않습니다 …") and the sentence under 레이아웃 ("행사 성격에 맞는 구성을 고르세요 …") are gone; the caption survives only as the preview's tooltip. The header meta line (event date) is gone everywhere; "최근 게시 …" moved into the publish chip's popover (reopened 2026-12-01, 공통 부분 일관성). Header actions and the one chip are unchanged.

## 행사 설정 확정 구성

The owner approved this composition on 2026-11-15 (`apps/web/app/console/events/[id]/settings/`, option A5: one workbench page). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-settings-composition.test.cjs` guards it. This is the only place that changes stage transitions, intake open/close and form publication, feature toggles, and basic information; 운영 현황·종료 흐름·결과 보고서는 모두 이 화면의 `#settings-stage`·`#settings-intake` 등으로 사람을 보낸다. The menu position (end of the 행사 준비 hub) stays.

- One workbench page, no tabs: the top event card holds the event identity (calendar block, name, meta, saved policy flags, 수정 button) and the stage block (five-step timeline, precondition, two-step transition with `StageTransitionConfirmation`). Below it two panels side by side (stacked on narrow screens): 참가 접수 and 운영 기능. `#settings-basics` opens the basics drawer; `#settings-intake`, `#settings-features`, `#settings-stage` scroll to their section with a brief highlight. A hash deep link never steals focus except for closeStep returns and linear-next handoffs, which focus the section heading.
- 참가 접수 reads as a status band (접수 중 green, 접수 닫힘 gray) with the version and the 접수 닫기 button beside it, then the application as attendees see it (field names from the workspace, required marked, 동의 문구 editable in place), then the single orange action: "양식 게시·접수 열기" when clean or closed, "변경 게시" when open with unpublished edits. 신청 항목 편집 goes to the separate 신청 항목 page. The honest-publicity notes (DRAFT/ENDED gating, ENDED publish block with close still available) are unchanged.
- (superseded 2026-12-01: now a grouped checklist called 사용 기능) 운영 기능 is eleven always-visible toggle tiles (checkboxes kept for keyboard and screen readers; checked tiles read selected with a dark inset ring). Changing a tile shows "저장 안 된 변경" with 되돌리기 beside the orange 운영 기능 저장. A changed tile carries an amber ring until saved.
- 기본 정보 editing lives in a right-edge drawer (`ConsoleDialog presentation="drawer"`, bottom sheet on phones): 행사명·주소 코드·고객사 / 날짜·시작·종료·정원 / 접수 정책 3개. 참가비 and 진행 형태 have no inputs: the price only matters with the payment feature this product never offers, and the format is display-only metadata shown nowhere (stored values are preserved verbatim in saves and conflict baselines).
- A published event (READY and beyond) that saves with a changed address code confirms first: 이전/새 주소를 나란히 보여 주고 확인은 검정 ("주소 바꾸고 저장"), never orange. Draft-stage saves skip the confirm. Existing duplicate-address and change-conflict handling is unchanged.
- Save, publish review, close confirm, conflict recovery, receipt recovery, permission locks and the draft guard (naming its dirty sections) are unchanged; recovery banners close the drawer so they are never behind the scrim, and the basics drawer reopens read-frozen while a request is unconfirmed.

Reopened 2026-11-19 (owner: the screens look plain; improve directly, keep behaviour and the one-orange-action rule):

- The event card's head carries a soft brand tint and a larger name; the stage block is a connected five-step stepper (finished steps green with a check, the current step an ink circle with a 현재 chip, the next step an outlined circle with a 다음 chip). Orange stays on the primary actions only.
- Each 운영 기능 tile shows a switch (ink track when on). The real checkbox stays inside the tile, transparent over it, so keyboard and screen readers are unchanged.
- Reopened 2026-11-20 (디자인 시스템 적용): 구조(탭 없음, 기본 정보 드로어, 참가비·진행 형태 없음)는 그대로 두고, 왼쪽에 설정 목차(`SettingsToc`: 번호·현재 상태 한 줄·"변경됨" 알약, 폰은 가로 칩 줄)를 붙였다. 행사 카드·참가 접수·운영 기능은 목차 오른쪽 한 열의 흰 카드+헤어라인(`heading="rule"`)으로 쌓고, 참가 접수는 상태 띠 아래에서 신청서 미리보기와 동의 안내를 나란히 둔다. 게시·저장 줄은 카드 아래에 붙는 sticky 바라 스크롤해도 같은 자리다. 저장 안 됨 표시는 `StatusPill`, 진행 단계 점은 주황이 아니라 잉크다. 운영 기능 타일은 데스크톱 3열.
- Reopened 2026-11-20 (공용 부품 보강): 접수 양식·운영 기능의 고정 저장 줄은 지역 `.saveBar`가 아니라 `ConsoleFormActions sticky`다. 목차(`SettingsToc`)는 지역 구현 그대로다.

Reopened 2026-12-01 (레이아웃 결함 수정, 구성은 그대로): 참가 접수의 게시 줄은 운영 기능 저장 줄과 같은 위치(보드 전체 폭, 그리드 아래)에 두고, 두 줄 모두 보드 이름 라벨을 화면에 되풀이하지 않는다(`sr-only`로만 남김). 동의 안내 textarea는 최소 열 줄 높이이고, `field-sizing`을 지원하는 브라우저에서는 화면 높이 60%까지 내용만큼 늘어난 뒤 안에서 스크롤되며, 하단 "참가자 화면" 펼침은 점선이 아닌 실선 줄에 제목·설명(선택 사항)·게시 상태를 나란히 보인다.

Reopened 2026-12-01 (owner: 설정이 어렵다, 시안 event-structure-20261201 B·C, phase 1b): the settings page is one column without a table of contents: 기본 정보 · 참가 접수 · 사용 기능. 사용 기능 is a grouped checklist (참여 이벤트 / 안내·기록 / 경품; same checkboxes, same `event.features` command) with a one-line plain explanation of what each feature adds to the menu or the attendee app. "양식 게시" is the screen's only orange and "사용 기능 저장" is secondary. The 진행 단계 block is a collapsed "행사 단계" row that `#settings-stage` and the close flow's `closeStep` open; the bottom 참가자 화면 disclosure is gone (it is a rail item). On the overview header the stage and intake pills are menu buttons (aria-haspopup, Esc returns focus, 44px) that state the current state and the consequence of the next step; because the transition commands live with their receipts, recovery and conflict handling in the settings page, the menu items link there instead of duplicating those commands (also on the 참가자 명단 header for intake). While the event is live the slim overview header row stays visible on wide screens so the menus stay reachable. This supersedes the earlier settings lines about the SettingsToc table of contents, the eleven toggle tiles, the orange 운영 기능 저장 and the stage block at the top of the page (those no longer apply; 운영 기능 is now called 사용 기능).

## 메시지 확정 구성

The owner approved this composition on 2026-11-14 (`apps/web/app/console/events/[id]/messages/MessagingWorkspace.tsx`, option B with a widened writing column). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-messages-composer-contract.test.cjs` guards it.

- The composer is one flat sheet: no card panel around it, and no boxed recipient summary, preview-of-selection, attachment, simulate option or review list. Hairlines divide.
- Steps are a horizontal ink-underline row with numbered dots. The active step is ink, not orange. Once past step 1 the chosen recipients stay as one hairline row with a ghost "수신자 변경".
- The writing column keeps the width. Step 2 is the writing column plus one narrow preview column (about 300px) on the right; the preview is a quiet bubble on the neutral surface. Do not put a step rail or any other column back beside the writing column.
- "발송 검토로" (and "내용 작성" on step 1) is the only orange action in the composer, left-aligned with the hint beside it. 이전, 수신자 변경, 발송 기록 보기, 내용 수정 and the header 참가자 명단 are ghost. Variable chips are neutral pills, never orange text.
- 발송 기록 / 템플릿 관리 tabs use the same ink underline. On the template tab the save button is the one orange action.
- Review stays a separate step. Scheduling, mock send and the send confirmation live there and keep the existing request gates and receipts.

Reopened 2026-11-19 (owner: the screens look plain; improve directly, keep behaviour and the one-orange-action rule):

- 발송 기록 / 템플릿 관리 are a segmented pill control; the chosen segment is ink-filled. Step 1/2/3 of the composer are pills with numbered dots; the current step is ink-filled.
- History opens with three filter cards (전체 발송, 예약된 발송, 확인 필요한 발송: label over a 32px count, ink outline when chosen, amber only for 확인 필요 when it is above zero). Rows keep the table but show channel and recipient count as quiet chips and status as a pill with a dot.
- Recipient selection shows the chosen count large on a soft band; each recipient row starts with a status-tinted initial avatar. The step recipient summary is a soft band with the count in heading size.
- Reopened 2026-11-20 (owner: 카드 띠도 개수 탭으로): 카드 띠 → 개수 탭. The three history filter cards are one row of count tabs (전체 · 예약 · 확인 필요; 확인 필요 amber) above the search; accessible names stay "전체 발송 N건" etc. Shared component `console-ui/CountTabs` (segmented control, pill count badges, ink fill when chosen, amber badge only for waiting work, scrolls inside its own box on phones). Big-number cards and rings stay only on 운영 현황, 현장 모드, 결과 보고서 and 기간 분석.
- Reopened 2026-11-20 (디자인 시스템 적용): the review step opens with one summary card (the count large, channel and send mode, a pill that says 실제 발송·되돌릴 수 없음 or 모의 발송, the 작성 요약 list including cost, and the exact wording) so everything checked before sending is in one place. History status, delivery status and the recipient avatars are `StatusPill` and `ConsoleAvatar`; empty lists are `ConsoleEmptyState`. Gates, receipts and the confirmation are unchanged.

Reopened 2026-11-23 (owner: "A로 하고, 내용은 목적 템플릿으로 불러와 쓰고, 화면은 한 화면 체크리스트"; mockup `design-review/messages-flow-options.html`). This replaces the step rules above; `tests/web-message-checklist-2026-11-23.test.cjs` guards it.

- One screen, four numbered zones in order: 1 받는 사람, 2 내용, 3 보낼 때, 4 발송 전 검토. A checklist row on top names each zone with what is filled (done items turn green) and moves focus to it. Nothing is hidden or gated by step; the submit (발송 검토) keeps every check, field error, receipt and the confirmation.
- 받는 사람 starts with audience presets: 참가 확정 전원, 확정자 중 아직 입장 안 함 (only people whose non-entry is known), 승인 대기. A preset replaces the selection with that whole group. 직접 고르기 is the existing filter-and-check list (open on desktop, height-capped; folded on phones).
- 내용 offers 목적으로 불러오기: built-in starting text for 전날 리마인드, 입장 안내, 일정·장소 변경, 당첨 안내, 감사 인사. Loading one never sends and never binds a server template. It replaces existing text only after a confirm. It fills the audience and time only when they are still empty, and never sets a time in the past. Saved templates stay as a separate picker.
- The record title is optional. When it is empty, the record is saved as "<목적 or 안내 메시지> · M/D".
- 보낼 때 is 지금 / 행사 기준 / 날짜·시각 지정. 행사 기준 computes one Korea-time reservation from the event date and says so: a later change to the event date does not move it. The server still stores an absolute time.
- The preview sits beside the content on wide screens. The send review is the only orange action in the composer.

Reopened 2026-11-24 (owner: 시안 A — "시각적으로 쓰기 좋고 직관적이게, 불필요한 기능이나 과정은 단순화·제거"; mockup artifact "메시지 작성 2차 시안"). This replaces the four-zone checklist above; the audience presets, purpose templates, 행사 기준 scheduling and automatic title stay. `tests/web-messages-composer-contract.test.cjs` and `tests/web-message-checklist-2026-11-23.test.cjs` guard it.

- One sentence names who, how and when: "[참가 확정 8명]에게 [문자]로 [지금 바로] 보냅니다". Each bracket is a pill that opens one inline panel at a time (누구에게: audience presets then 직접 고르기; 어떻게: 문자 / 카카오 알림톡 and the 문자 대체 choice; 언제: 지금 / 행사 기준 / 날짜·시각, 예약 실행 방식). Empty pills are dashed. Warnings about recipients stay visible under the sentence even when the panel is folded.
- Below the sentence: purpose chips, then the message body with the personalization chips. 더 보기 folds the photo attachment, the record title and the saved-template picker (for 알림톡 the saved template lives in the 어떻게 panel because it is required).
- The phone preview is always visible: a sticky phone frame beside the writing on wide screens, a bottom sheet opened by 미리보기 on phones (Esc or 닫기 closes it). Substituted values are marked so the operator sees what changes per person.
- The 4-item checklist, the separate review card and its duplicate summary list are gone. The send area is a short summary line, the 모의 발송 choice and one orange 발송 검토 button in a bottom dock; the confirmation, receipts and every check still run on that button.
- 자동 안내 (owner 2026-11-24, "그렇게 다 해줘"): the workbench has a fourth ink tab, 자동 안내 (`AutoNotifyPanel.tsx`), with two independent rule cards (참가 확정 안내, 행사 리마인드). Each has an on/off checkbox, the text and, for the reminder, 행사 N일 전 + time. Rules are off by default; turning one on always passes an in-place confirm. The pill reads 켜짐 only when the server runs automatic sends and the provider is connected, otherwise 켜짐 · 지금은 보내지 않음. The card's save is its one primary (disabled until something changed). `tests/server-auto-notify.test.cjs` guards the wiring.

Reopened 2026-11-25 (owner: 작성 화면 사용성; where this differs from the text above, this wins; `tests/web-message-backlog-2026-11-24.test.cjs` and the message contracts assert it). The header's 참가자 명단 link is gone. 발송 연결 is one always-visible row (미연동 pill, the organisation's state, `/help` link ("도움말 보기"; the product has no screen that connects a provider) when unconnected, and a note only while automatic sends are off), with no disclosure. A loaded-purpose notice clears itself after 3.5s and "작성 중인 내용은 그대로 남아 있습니다" is gone. The 더 보기 fold is gone: the saved-template picker sits with the purpose chips under 템플릿으로 시작, the photo field is always visible, and the record name is automatic with a 바꾸기 button that opens the field. Replacing the text from a template asks in a modal. The body has undo/redo (Ctrl/⌘+Z, Shift+Ctrl/⌘+Z, Ctrl+Y, and two buttons); a chosen photo shows a thumbnail on narrow screens (the desktop preview already shows it). Send safety, charset checks, mock-send rules and recipient review are unchanged.

Reopened 2026-11-26 (owner: 부분 시안을 비교한 뒤 "전체 개선안"을 코드로; mockup artifact "메시지 작성 개선안"; where this differs from the text above, this wins; `tests/web-message-composer-2026-11-26.test.cjs` and the message contracts assert it). The composer stays one sentence, but the three pills no longer open folded panels: they scroll to four always-mounted zones, **1 누구에게 · 2 어떻게 · 3 언제 · 4 무엇을** (numbered because it is a real order), each a set of cards. Orange stays on 발송 검토 only; a chosen card is an ink outline, never orange.

- Sentence: ink pill once someone is chosen, a dashed "받는 사람 선택" before. It is sticky on wide screens (keyboard focus lands below it via `scroll-margin-top`); on phones it scrolls away and the bottom send bar repeats it once it has and someone is chosen. The send review (`campaign-submit`) sits under the phone preview in one sticky rail on wide screens and sticks to the bottom on phones.
- 1 누구에게: four cards in two columns, the three audiences and 직접 고르기. A card carries one quiet line at most; two audiences that hold the same people say so on the card ("지금은 전원과 같음"); an empty audience is disabled with a 0명 pill. 직접 고르기 shows "열기 →" (or "N명 선택 중" when the selection matches no audience), never a count that reads as an audience. Under the cards one number, "선택 N명", with 확정 / 승인 대기 / 대기 명단 as pills; the amber warning appears only when 승인 대기·대기 명단 people are mixed in. The list is the shared drawer dialog (sticky title and 완료, bottom sheet on phones) opened by the card or by a flow that needs a decision (a reload opens it only when someone was left out or changed). Enter in its search never starts the send review.
- 2 어떻게: `OptionCards` (native radios drawn as icon cards; one quiet line of what happens): 문자 · 사진 문자 · 카카오 알림톡, the Kakao yellow only on the last. 사진 문자 shows a drop zone for one photo (drag or pick; type-checked; the fit/upload/receipt path is unchanged); deleting the photo keeps 사진 문자 chosen, choosing 문자 drops it, and a photo message without a photo is still refused at review. 알림톡 keeps its 문자 대체 choice; the template is chosen in zone 4.
- 3 언제: 지금 · 행사 하루 전 (the card names the chosen offset in words; the offset and time controls and the rule that the reservation follows a later date change stay) · 날짜·시각 지정. The two execution radios are gone. A real reservation shows one line: it goes out by itself only where this server can run reservations (automatic runs on, worker started, eligible, provider connected), and only then is 자동 the default; otherwise the default is 직접 실행 ("발송 기록에서 ‘발송 실행’을 눌러야 나갑니다") and choosing 자동 on such a server says it will not go out until automatic runs are on. A mock reservation stays manual. Either mode is one ghost switch away; the review confirm still carries the full notice.
- 4 무엇을: for 문자 the purpose chips, the saved-template select and the body (unchanged). For 알림톡 the approved templates are cards (up to 6; a longer list stays the native select) with the optional one-line note set in 템플릿 관리 (설명 (선택), 80 characters, never sent to recipients; stored as `template.save` `description`, omitted keeps the old note, empty clears it). The approved text is never editable and never printed on the card; the phone preview shows it.

Reopened 2026-11-29 (owner: UX 개선 7호): the order is now **1 무엇을 · 2 누구에게 · 3 어떻게 · 4 언제 · 5 내용**. 무엇을 (purpose chips plus 직접 쓰기, the saved-template select, or the approved 알림톡 template cards) sits right under the sentence; the body, personalization chips and record name stay last as 내용 (no heading for 알림톡, whose text is not editable). What a chip fills is unchanged. Superseded here: "4 무엇을" above.

Reopened 2026-12-01 (owner: 경고 정리): 상단 연결 띠는 두 줄이다. 1행은 상태 칩, 연결 문장, 도움말 링크(ghost, 미연동일 때만; 600px 이하에서는 다음 줄)이고, 2행은 예약 자동 실행 안내와 확인 시각을 띠 전체 폭의 muted 보조 줄로 두며 해당될 때만 보인다. 문구와 의미는 바뀌지 않았다.

Reopened 2026-12-01 (owner: 불필요한 머리 정리): 연결 띠는 한 줄이다. 상태 칩, 연결 문장, ghost "예약 실행 안내"(예약 자동 실행이 꺼져 있거나 작업자 시작을 확인하지 못했을 때만), ghost "도움말 보기"(미연동일 때만)가 같은 줄에 놓이고, 좁으면 다음 줄로 감긴다. 예약 자동 실행 안내와 확인 시각은 "예약 실행 안내"를 눌러야 띠 아래에 펼쳐진다(aria-expanded). 단 예약(SCHEDULED) 메시지가 하나라도 기다리고 있으면 안내는 접기 없이 바로 보이고 버튼은 사라진다(2026-11-25 "바로 보임"의 취지는 조치가 필요할 때 유지). 탭과 같은 이름의 소제목(발송 기록·메시지 템플릿·자동 안내)은 화면에서 빼고 영역 이름으로만 남기며(스크린 리더용), 새로고침과 "메시지 작성"(발송 기록 탭), 목록 새로고침(템플릿 관리 탭)은 탭 줄 오른쪽에 열린 탭의 것만 보인다. 템플릿 관리의 설명 한 줄은 탭 이름의 되풀이라 없앴다. 의미·권한 게이팅은 그대로다.

## 현장 운영 확정 구성

The owner approved this composition on 2026-11-14 (`apps/web/app/console/events/[id]/operations/OperationsWorkspace.tsx`, mockup scene A3). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-operations-composition.test.cjs` ("approved operations design stays locked") guards it.

- One page, no sidebar nav. Section anchors (`ops-desks`, `ops-booths`, `ops-staff`, `ops-display`, `ops-participation`, `ops-booth-mode`, `ops-booth-map`) stay for deep links and the team handoff.
- Desks are the only bordered card: the running count as the figure ("2 / 3 가동") with an ink bar. Booths, display and participation are plain; the staff gap list is a soft surface, like the overview's queue.
- A location row is a name, one quiet line, who is on duty as initials (an empty place is a dashed plus), and one control. The whole row opens its detail dialog. Desks carry a switch; stopping one asks first. Booths follow their schedule and show a dot plus word, never a switch. In 참가자 셀프 스캔 an available booth row also carries a QR 안내판 print utility beside that status; the booth still opens from the whole row. A stopped row dims by muted text, never by opacity.
- Reopened 2026-11-29 (booth QR review: 부스(선택) 안내판 QR 인쇄). A booth poster opens from the booth row with the same `ET:BOOTH:event:booth` value that a staff phone and a participant phone read. The sheet names the booth and zone, says how to reach the scan step from the attendee home, and says a reprint keeps earlier posters valid. Preview and print write no visit, rotate no code, and change no booth state.
- No secondary buttons inside rows. Edit, add and release (`staff.unassign`) live in the detail dialog.
- Reopened 2026-12-01 (owner: MVP 운영 단순화, 메뉴 8개): the rail item and the page title are 현장 관리 (was 출입 관리). Both of its views (the receiving screen and the `?setup=1` desk/booth/staff view) carry the switch 「입퇴장·데스크 | 경품」 in the header's top row (reopened 2026-12-01, 공통 부분 일관성); 경품 opens 경품 지급 (`/rewards`) and is drawn only while the event has the 경품 feature. 스태프 배정 stays where it already was, the header ghost button and the duty rows of this screen (the 팀·권한 screen links here: 「현장 관리 · 스태프 배정으로 이동」); no composition above changes.
- The page owns one assignment entry in the header. It is the only primary while some place has no one on duty and a ghost otherwise; gap rows name the place with a ghost "배정".
- Text budget: a row says its name, one line of facts and its state in words. No panel subtitles, no repeated links, no standing explanations.

Reopened 2026-11-19 (owner: the real screen looked plain; `tests/web-operations-composition.test.cjs` now asserts this composition):
- The page opens on a three-card summary strip: 데스크 가동 N / M, 부스 운영 N / M (only with 부스 인증 on) and 담당 배정 N / M곳. These are the bordered units; the desk list is a plain ledger, no panel. The coverage card turns amber when a place has no one on duty.
- A location row leads with a tinted kind tile (desk, tablet, booth; green running, grey stopped, blue waiting, amber needs checking), then name (17px) and the same one quiet line, who is on duty as faces plus the first name ("담당 필요" in amber for an empty place), a chevron and the run control. Row copy and the switch/dot rule are unchanged.
- 스태프 배정 gaps are an amber block: a count head and one row per place with an outlined "배정" pill with a plus icon (ghost role).
- 전광판 출력 is a dark stage (state dot beside the current output, light apply button, outlined "행사장 화면 열기"); the page still has one orange action.
- 부스 인증 방식 and 부스 지도 sit side by side as two folded setting cards; summaries keep their text and anchors.

Reopened 2026-11-20 (입장·스태프 + 현장 모드; owner approved proposal C of `design-review/onsite-ux-proposal.html`). This block wins over the bullets above where they differ:
- The screen is named 입장·스태프 and reads as three numbered steps in one column: ① 입장 데스크 만들기 (`ops-desks`), ② 스태프 배정 (`ops-staff`; its status pill and gap list are amber while a place has no one on duty), ③ 스태프 폰에서 스캔 (`ops-scan`: login address with copy, three lines of instructions, a phone preview of the staff scan screen in `DeviceFrame`). Each step states its state in a pill in the section's description slot.
- 부스 (선택) (`ops-booths`) and the two booth presets appear only with 부스 인증 on; with it off there is one quiet line with a "부스 인증 기능 켜기" ghost link.
- The 전광판 출력 block (`ops-display`), the 참여 진행 block (`ops-participation`) and the three-card summary strip are removed from this screen (big-number strips stay off work screens). The venue-display output and the participation work moved to 현장 모드. Commands, receipts, recovery, draft guard and the team handoff (`ops-staff`) are unchanged; `display.set` is no longer sent from here.

### 화면 구성 규칙 (every screen)
- One bordered card per page, the figure that matters most; other regions take the form of their role (soft surface, plain list, flat line).
- A state is shown by its control or one word, not by a chip beside a button that says the same thing.
- A link or action appears once per page unless two entry points do different jobs.
- Rows are not wrapped in cards, and dimming never lowers text contrast.
- Reopened 2026-11-20 (디자인 시스템 적용): 입장·스태프의 3단계를 흰 헤어라인 카드 3장(1 데스크, 2 스태프 배정, 3 스태프 폰 스캔)과 선택 카드 1장(부스)으로 다시 짰다. 단계 상태는 공용 `StatusPill`이고, 비어 있거나 담당이 없는 단계는 앰버 알약과 앰버 카드 테두리로 보인다. 담당자는 `ConsoleAvatar`, 빈 목록은 `ConsoleEmptyState`다. 글자 크기·굵기·모서리는 토큰으로 옮겨 하드코딩이 0이 됐다. 폰에서는 스캔 폰 목업을 숨긴다. A3의 위치 행(타일·이름·담당자·가동 스위치), 담당 없는 곳 목록, 접힌 프리셋 2개는 그대로다.
- Reopened 2026-11-24 (owner: 진행 중 데스크 보드; `tests/web-operations-composition.test.cjs` asserts it; commands, receipts, recovery, draft guard and the team handoff are unchanged): only while the event is LIVE the page opens on a **desk board** under the header, one card per desk (two columns on desktop, one on phones). A card is a status dot, the desk name and its run switch (the same switch and confirm-before-stop as the list), the number of people processed at that desk as a big figure with "명 처리", "마지막 처리 N분 전", the staff on duty as an initial face and the first name ("외 N명" when there are more), and "상세 ›" at the right; the whole card opens the existing desk detail dialog. A desk with no one on duty is an amber card (`--warning-soft` fill, `--warning-line` border) that says "스태프가 없습니다" with a white "배정" button (the existing assignment flow, not a primary). A stopped desk dims by muted text, never by opacity. The figure is one desk's number, so this is not a big-number strip; desks are never merged into a one-line summary. The counts come from the entry records with the same rules as 운영 현황: corrected records are left out, one person counts once per desk, cancelled participants are left out, an entry desk counts IN and an exit desk counts OUT, and the last processing is that desk's latest uncorrected record. Records that cannot be read (`checksAvailable` or the operator report source is false, or a record is malformed) show "확인 불가" and no number. Time reads "방금", "N분 전", "N시간 전", then a clock time. There is no "접속 중" mark because the server records no presence. Below the board the three setup steps fold into one line ("설정 3단계 · 데스크 만들기, 스태프 배정, 스캔 안내" with "모두 완료" or "N단계 남음"; a native disclosure, 52px row), and one more line shows the staff login address with its copy action. Opening the fold shows the three step cards exactly as before, booths and the two booth presets included. A hash on `ops-desks`, `ops-staff`, `ops-scan`, `ops-booths`, `ops-booth-mode` or `ops-booth-map` opens the fold and scrolls to it, so deep links and the team handoff work while it is folded. Preparing, ended and archived events keep the three numbered steps. The page still has one primary, the header "스태프 배정", only while some place has no one on duty.

Reopened 2026-11-25 (owner: "복잡한 과정은 벗기고 쓰기 좋은 화면"; where this differs from the text above, this wins; `tests/web-operations-composition.test.cjs` asserts it). Staff assignment is optional. Each running desk card carries "이 기기에서 열기" (orange only when a single desk is running), which opens the field screen for that desk in a new tab. The header 스태프 배정 is a ghost, a desk with no one assigned is not amber and has no card 배정 button, step 2 is "휴대폰 스태프 (선택)" on a quiet surface, and step 3 is "입장 처리" (this device or a staff phone). Going live needs one running entry desk, not an assignment.

Reopened 2026-11-25 (owner chose the mockup 입장 화면 시안 v2; supersedes the entry panel in the block below). 출입 관리 is the receiving screen itself, inside the console frame and on paper (`operations/EntryHome.tsx`, `StaffEventWork` with `embedded`). Top: a two-part switch — 입장 in success green, 퇴장 in info blue — and "N명이 지금 행사장 안에". The stage carries the mode's soft ground and border and shows one thing: "입장 받는 중 / 퇴장 받는 중", the next person's card, or the result, which returns to waiting by itself. Right: 기다리는 사람, or 방금 나간 사람 at exit. Bottom: 이름으로 찾기, 안내판 인쇄, 휴대폰 연결, 더 보기, and 명찰 자동 인쇄. 더 보기 holds code entry, recent entries and correction, rewards, name tag paper, sound, auto-advance, 받는 곳 and "여러 곳 · 부스 · 스태프 설정" (`?setup=1`, which is the earlier operations page; `#ops-` links and the 팀·권한 handoff open it too). Before LIVE one panel holds one next step (행사 시작 after a confirmation that the stage cannot go back; the entry desk is made then). A laptop (1024px up with a mouse or trackpad) offers no camera on either the console or the staff screen; phones and touch tablets keep it. The staff account screen stays dark. `scripts/web-venue-arrival-audit.cjs`.

Reopened 2026-11-25 (owner: 데스크 절차 제거 — "입퇴장 관리 페이지에 들어가 노트북으로 하면 된다", "입장일 땐 찍으면 다 입장, 퇴장일 땐 다 퇴장"). The menu is 출입 관리. The page leads with one white panel: "지금 찍으면 입장/퇴장" and one primary (입장 받기 준비 → 행사 시작하러 가기 → 이 노트북에서 열기, or 다시 받기 when stopped) with 안내판 인쇄 beside it. The desk board, the three setup steps and 스태프 배정 appear only after "여러 곳에서 따로 받거나 스태프 계정을 쓸 때" (or an `#ops-desks`-style link or a 팀·권한 assignment handoff). On the desk screen an operator sees a two-part 입장/퇴장 switch instead of the desk name; switching keeps the desk running, and other screens still confirm the new direction. The desk select is hidden when there is only one desk. The poster reads "입장·퇴장 여기를 찍으세요"; at a desk set to 퇴장 the phone shows 퇴장 and records the exit at once (only someone inside can leave). `scripts/web-venue-arrival-audit.cjs`.

Reopened 2026-11-25 (owner: 필요한 보완 모두 진행). At a desk without name tags a phone arrival waits for the staff; the desk poster's third step and the attendee pass then say "입장 확인" instead of 명찰.

Reopened 2026-11-25 (owner: 안내판과 명찰 설정). Entry desks have "안내판 인쇄" on the live card and in the desk detail: a preview and one "인쇄하기"; the paper size is the print dialog's choice and the layout scales to it. The desk editor adds 명찰 출력함/없음 for entry desks.

Reopened 2026-12-02 (owner: "스태프 범위는 아예 축소, MVP는 검증 가능한 선에서"; where this differs from the text above, this wins; `docs/design-decisions.md` H1~H11 and `tests/web-staff-freeze-contract.test.cjs` assert it). 2026-12-02 보류: 스태프 전용 입구는 MVP 밖, 입퇴장은 콘솔 현장 관리로. Inside the console, team members work from their own console accounts on 현장 관리 (receiving, desks, booths, rewards). The staff-only scope is frozen, not deleted: the server's STAFF role, commands, permissions and data, the `/staff` screens, `StaffEventWork` and `DeskArrivals` (which the 현장 관리 receiving screen shares), existing STAFF accounts and their login to `/staff`, and the login role routing stay as they are. Only the ways to start staff work from the console are hidden: 팀·권한 no longer offers 현장 스태프 when inviting or changing a role, has no 현장 스태프 filter and no 현장 배정 section (an existing STAFF account stays in the list under 전체 with the role name 현장 스태프, and keeps its other management); 현장 관리 setup has no 스태프 배정 button, no 「휴대폰 스태프 (선택)」 step (setup is two steps: 입장 데스크 만들기, 입장 처리, folded as "설정 2단계"), no staff login address row or copy action, no `/staff` link on desk cards, and no 배정·담당 추가 on desk and booth rows or dialogs (an existing assignment still shows, and its dialog offers only 「해제」, see H9). New events start the booth certification mode as 참가자 셀프 스캔 (`SELF`); existing events keep their stored mode, and the two modes and their explanations stay on 부스 인증 방식. The help page and the menu search words no longer name staff entries. A separate staff app is only a design memo (`.omc/plans/staff-freeze-and-app-direction-20261202.md`); nothing of it is built. H8: when an event's booth mode is 스태프 확인 (STAFF) and it has both a desk and a booth, the receiving screen draws a two-segment 「데스크 | 부스 인증」 switch (`consoleTask`, 44px segments, existing tokens) above the in-out switch; choosing 부스 인증 replaces the desk controls (in-out switch, 이름으로 찾기, 안내판, 휴대폰 연결, 명찰 자동 인쇄, F2/F3) with the booth picker, and SELF events show the desk only, as before. When no desk is running (or the operator has booth permission without desk permission), a STAFF-mode event with booths still opens the receiving screen, starting on 부스 인증. H9: an existing staff assignment can be released from the desk or booth dialog (「해제」); nothing adds one, and an old `?assignAccount=` address only shows 「지금은 현장 스태프 배정을 제공하지 않습니다.」.

## 현장 모드 확정 구성

Reopened 2026-12-01 (owner: MVP 운영 단순화): 별도 관제 화면은 MVP 밖이라 보류한다. 현장 모드 is on no menu, in no search result and has no link from the overview or 참여 프로그램; the route `/live` and this code stay (parked, not deleted; the venue-screen output moved to 참여 프로그램). Nothing below is developed further.

The owner approved this composition on 2026-11-20 (proposal C, `design-review/onsite-ux-proposal.html`; `apps/web/app/console/events/[id]/live/`, route `/live`, rail group 당일 — superseded 2026-12-01: no rail item). Change it only on a new owner decision. `tests/web-live-mode-composition.test.cjs` and `scripts/web-live-mode-audit.cjs` guard it.

- One dark room (stage tokens through local custom properties) to keep open beside the stage. A view and control surface over existing data and commands: it adds no server command and no data shape. Every write is `display.set`, `module.status`, `module.reveal`, `draw.run`, `draw.publish`, `draw.program.run` or `reward.fulfill` with the source screen's confirmation copy, receipts and recovery (서버 처리 확인 / 같은 요청 다시 시도 / 확인 전 그만두기).
- Top bar: event name, clock, entry progress (입장 n / 등록 m · 정원 · %), the "행사장 화면 송출 중" state, 관리 화면으로, last-updated time with 지금 확인. Three panes from 880px of room width (진행 순서 · 지금 행사장 화면 · 실시간 현황); narrower, the venue screen and big controls come first and the schedule folds under one line (DOM order is schedule, stage, side so focus follows reading order).
- 진행 순서: the day's program in order with done / current / next from the browser clock (a cue without an end time runs to the next cue); participation events attach to a cue by title match, and events open now attach to the current cue. 지금 행사장 화면: the real `/screen/:slug` in a `DeviceFrame` screen, the output picker with 출력 적용, the event picker, and big 열기 / 마감 / 결과 공개 / 추첨 controls (one primary at a time: 열기 or 마감). 실시간 현황: response count (poll tallies), 다음에 할 일, 검토 대기 links, 경품 지급 대기 with 지급.
- Gates: before 진행 중 only a "행사를 진행 중 단계로 바꾸면 사용할 수 있습니다" panel; 종료·보관 is read-only; each control group follows its source screen's `canWriteEvent` scope and feature. Read-only operators see the same panes with no controls (not disabled ones).
- Refresh: visibility-aware polling (10s, `ifVersion` shortcut), the console freshness subscription, and a failed read keeps the last good screen with an inline retry. Targets are 48px, status changes are announced (`aria-live`), motion respects reduced-motion.

Reopened 2026-11-20 (디자인 시스템 적용, C1): the dark stage and three-pane layout stay. The middle pane now leads with 무대 이벤트 and the selected event's control panel, where the one primary (열기 or 마감) is the biggest control (88px, 800 weight), and the venue-screen preview, output picker and 추첨 프로그램 follow. The right pane starts with 다음에 할 일 and is sticky on wide rooms. Event status is `LivePill` (a local dark-stage `StatusPill`: same shape and type tokens, stage line colours; OPEN green, DRAFT amber, CLOSED quiet). Weights are 400/600/800, sizes `--text-*`, radii `--r-*`. Needed in the shared kit: a `StatusPill` tone for dark surfaces.
- Reopened 2026-11-20 (공용 부품 보강): 상태 알약은 지역 `LivePill`이 아니라 공용 `StatusPill`의 어두운 면 톤(`on-dark-ok`·`on-dark-wait`·`on-dark`)이다. 고른 칩(밝은 바탕) 위에서만 알약이 방 바탕색 위로 올라가는 규칙은 `live.module.css`에 남아 있다. `.room`의 여백 초기화는 명시도 0(`:where`)이라 `!important` 세 곳이 없어졌고, 48px 대상은 `[data-action-variant]`로 고른다.

Reopened 2026-11-25: the entry line adds "도착 대기 N" while people are waiting for a name tag.

Reopened 2026-11-29 (owner: 운영 흐름, `tests/web-live-mode-composition.test.cjs` asserts it): acting on an event pins that event as the selected one before its status changes, so closing a quiz leaves the same panel in place with 받은 응답 and makes the next step 「결과 공개 · 정답」 the one primary (다시 열기 stays supporting). The 정답 공개 confirmation carries one optional checkbox, 「행사장 화면에도 정답 표시」, on by default only where `display.set` is allowed; confirming sends `module.reveal` with `showOnScreen` in the same transaction and receipt, so the venue screen moves to the quiz answer scene without a second 출력 적용, and a missing screen setup rolls the reveal back instead of leaving the quiz half-published. The output picker's first choice is named 「자동 순환 (공지 · 프로그램)」 for what it actually runs.

Reopened 2026-12-01 (owner: 무대 우선 시안 + 접힌 아이콘 메뉴): 일반 콘솔은 펼친 메뉴, 현장 모드는 메뉴 아이콘만 보이는 좁은 레일이 기본이다. 토글로 언제든 펼치거나 접고, 기존 메뉴 접근·활성 상태는 유지한다. 모바일 드로어는 그대로다. 현재 프로그램과 행사장 출력을 먼저 두고 일정·검토·경품 등 보조 작업은 아래 또는 접기 뒤에 둔다. 진행 중인 퀴즈의 주 행동은 「마감하고 정답 공개」, 보조 행동은 「응답만 마감」이다. 정답이 미공개된 마감 퀴즈는 다시 열 수 있다. 「송출 창 열기」는 별도 관객 탭을 재사용한다.

Reopened 2026-12-01 (owner: 빈 상태 정리): 비활성 "출력 적용"은 헤어라인과 옅은 채움으로 버튼 모양을 유지한다. 640px 이상에서 진행 순서와 지금 진행 카드는 행 높이까지 늘어나고(빈 문구는 위쪽 정렬), 오른쪽 레일은 자기 높이와 sticky를 유지한다. 좁은 화면의 순서와 DOM 순서는 그대로다.

Reopened 2026-12-01 (owner: 머리 영역이 불필요하다): the events list has no visible page title row; the rail already names it. "새 행사 만들기" is the last control of the one toolbar row (search, 승인 대기만, view switch, then create); non-owners see the short note in its place. Phones keep the title and show the button as a full-width bar under the toolbar. With several events the list reads: the one running event as the dark card, then 지금 챙길 행사 (other running, today, tomorrow, approvals waiting), 다가오는 행사 and 지난 행사.

## 행사 목록 확정 구성

The owner approved this composition on 2026-11-14 (`apps/web/app/console/ConsoleHome.tsx`, mockup B2). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-console-events-composition.test.cjs` ("approved event list design stays locked") guards it.

- No card around the list and no column header. The page title already says "행사"; the section title and count stay for assistive technology only.
- The running event is the page's one card: name large, date and place, and a text link "운영 현황 열기". With several running events only the first leads; the rest stay in the list.
- Stage filters are ink-underline tabs with counts, not a dropdown. The approval-only toggle and the 콜시트/달력 switch are quiet text, selected in ink, never orange. The create button is the page's only orange.
- Rows are grouped "다가오는 행사" then "지난 행사". A row is a stage dot (running green, preparing amber, done hollow), the name, one date line with the date in strong type ("11월 26일 (목)", the year only when it is not the current one), the countdown and an arrow. The stage word lives in the accessible name, not in the line.
- The next action sits at the row's end as amber text only when one exists (today: "승인 대기 n명 처리"). It is a sibling link, never nested in the row link.
- The directory carries no progress numbers; showing live entry counts here needs a server change first.

Reopened 2026-11-19 (owner: the screens look plain; improve directly, keep behaviour):

- Stage filters are four summary cards that stay the filter: a 32px tabular count and a share-of-all bar, ink outline when chosen, a green dot and bar for 진행 중. The approval toggle is an outlined pill that turns solid ink when on and carries its count in an amber chip when work waits. 콜시트/달력 is a segmented control with icons and sits in the search row. Search is a round field with a magnifier.
- The running event is one dark card (ink with a brand glow): a live chip, the name in white, a white "운영 현황 열기" pill.
- A row leads with a date tile (month over day, tinted by stage), then the name with a tinted stage pill (dot plus word, aria-hidden because the stage word stays in the accessible name), the date line, the countdown (today and tomorrow are an ink pill) and an arrow. Waiting approvals are an amber pill; groups show their counts.
- Reopened 2026-11-20 (owner: 카드 띠도 개수 탭으로): 카드 띠 → 개수 탭. The four stage cards are one row of count tabs (전체 · 준비 중 · 진행 중 with a green dot · 종료); the dark running-event card and the date-tile rows are unchanged. Shared component `console-ui/CountTabs` (segmented control, pill count badges, ink fill when chosen, amber badge only for waiting work, scrolls inside its own box on phones). Big-number cards and rings stay only on 운영 현황, 현장 모드, 결과 보고서 and 기간 분석.

Reopened 2026-12-01 (owner: 시각적으로 좋게, 숫자·텍스트로 꾸미지 말 것, 시안 events-home-visual-20261201 V1): in the cards view the running event is a hero about 280px tall (220px on phones): the event's own theme colour mixed with ink plus the existing orange glow, one large name, one quiet line (date · time · client · venue) and the white 운영 현황 열기 pill; `heroTheme` computes the mix from the hex so white text, the status chip and the quiet line stay at 4.5:1 or better on every face (light colours get more ink; no theme colour falls back to the ink card). The other events stay grouped as 지금 챙길 행사 / 다가오는 행사 / 지난 행사 and are cards in a grid (3 columns from 1100px, 2 on tablets, 1 on phones; a group of exactly two uses two columns): a light theme band, the date tile overlapping it, the name, a small stage pill and the date line, with no counts, bars or explanatory text. The whole card is one link, the 승인 대기 follow-up is its sibling, and there is no dashed "+ 새 행사" tile (owner 2026-12-01: it repeated the toolbar's 새 행사 만들기, which stays the one orange way to create). The calendar view keeps its rows.

## 결과 보고서 확정 구성

The owner approved this composition on 2026-11-15 (`apps/web/app/console/events/[id]/reports/`, option "최종안": 탭 + 문서 카드 + PPTX 내보내기). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-reports-composition.test.cjs` guards it; `tests/web-reports-presentation.test.cjs` and `tests/web-reports-archive-checklist.test.cjs` keep pinning the A4/16:9 toggle and the print-clone/checklist mechanics those files describe.

- Reopened 2026-12-01 (owner: MVP 운영 단순화, 메뉴 8개): the screen sits under the 결과 보고서 rail item with the switch 「보고서 | 현장 사진 | 기간 분석」 above it (현장 사진 only for those who may manage evidence photos); the "기간 분석" ghost link in the 결과 분석 box is gone because the switch is the one way there. The 경품 지급 screen moved under 현장 관리. The screen's own underlined tab row (행사 마감 | 보고서) is merged into that switch, so it is one row 「행사 마감 | 보고서 | 현장 사진 | 기간 분석」: the first two segments are the same in-page tabs as before (`ConsoleSectionNav variant="switch"`: tablist, arrow keys, `aria-selected`, `#event-close` / `#reports-list` / `#report-<id>` addresses, focus handoff), the last two are links to their own routes. While the report loads or fails, 보고서 is a plain link and 행사 마감 is not drawn.
- 마감 지도와 결과 분석·보고서 내용의 세 구역은 하나의 항상 보이는 "보고서" 패널로 합쳐졌다. 결과 분석(입장률·집계)과 보고서 내용(선택한 보고서)은 더 이상 따로 클릭해서 열어야 하는 탭이 아니다. 공유 섹션 내비게이션은 "행사 마감"·"보고서" 두 개만 남았다; 선택한 보고서는 그 "보고서" 탭 자체의 `fragment`(`#report-<id>`)로 계속 주소를 갖는다.
- 마감 지도(`EventCloseFlow.tsx`)는 점 + "마감 N/7 · 다음 할 일" 한 줄과 그 줄 끝의 이어가기 링크/버튼으로 줄었다. 승인 대기·접수·단계 사실 표(`closeFacts`)를 포함한 전체 7단계 체크리스트는 지우지 않고 그 아래 `<details>`("전체 마감 단계와 전제 확인")에 그대로 접어 넣었다.
- 보고서 선택은 잉크 밑줄 탭 전환기(제목 + 공유 완료/초안 점·글자)로 바뀌었다. "보고서 만들기" 버튼은 기존 접근성 이름과 권한 게이트를 그대로 유지한다.
- 선택된 보고서는 회색 "책상"(`.pageDesk`) 위에 A4/16:9 측정값을 유지하는 카드(`.reportDoc`, 위쪽 `.cardBand`가 `report.color`를 띠로 표시)로 보인다. 카드 안 참가·입장 섹션에는 등록 그룹 구성비 막대+범례가, 참여 콘텐츠에는 같은 색 막대 리스트가, 만족도에는 평균 미터가 추가됐다 — 모두 저장된 텍스트 설명에 얹힌 시각 레이어일 뿐이며, 숫자가 검증되지 않으면(결측·비정수·음수·합계 0) 차트를 그리지 않고 기존 "확인할 수 없습니다" 문구만 남는다.
- 보고서-최근 집계 차이는 덤벨(저장값 ↔ 최근값, 선으로 연결)로 먼저 보이고, 정확한 숫자 표는 그 아래 `<details>`("보고서-최근 집계 비교표 보기")에 접혀 있다.
- 오른쪽 고정폭(300px) 레일: "결과 분석" 박스(항상 보임, 입장률 미터 + 기존 KPI 그리드 + 경고 + 그룹·부스·프로그램 상세 — 부스 표 아래 정원 대비 이용률 막대 추가)와 "실행" 박스(보고서가 열려 있을 때만: A4/16:9 보기 전환, 편집/공유 완료 또는 새 버전 만들기, 내보내기 묶음, 마감 핸드오프 링크). "조회된 집계 보기" 핸드오프 버튼은 분석이 항상 보이므로 제거했다.
- 등록 그룹 막대만 쓰는 전용 3색(`--series-blue #2a78d6`, `--series-orange #eb6834`, `--series-aqua #1baf7a`, `apps/web/app/tokens.css`)은 dataviz 스킬 `validate_palette.js`로 라이트모드 검증됨(인접 CVD ΔE 9.2, 일반 ΔE 27.6). 이 화면의 다른 곳과 제품의 나머지 전부는 여전히 잉크+브랜드 오렌지.
- PPTX 내보내기는 `pptxgenjs`를 클라이언트에서 동적 import해 표지(어두운 배경 + 오렌지 킥커 + 큰 제목) + 핵심 숫자 + 참여 콘텐츠 + 만족도 + 사진 슬라이드를 한 번 채워 내려준다(xlsx export와 같은 패턴, 새 서버 커맨드 없음). 사진은 `/api/events/:id/files/:fileId`를 fetch해 base64로 넣고, 한 장이 실패해도 나머지 내보내기는 계속된다. 버튼 옆에 "꾸미기는 파워포인트·키노트·캔바에서" 안내 문구가 있다.
- 내보내기 묶음(PPTX/JSON/인쇄)은 ghost 역할로 낮췄다(보조 버튼 수를 줄이는 Action role rules 판단); 내용 편집·취소·닫기 같은 실제 대안 행동은 secondary로 남았다.

Reopened 2026-11-19 (owner: 실제 화면이 밋밋하다 — 작은 회색 글씨·얇은 선, 숫자가 글씨로만 있다). 구성(탭·문서 카드·레일, PPTX/JSON/인쇄)은 그대로, 표현만 도형 중심으로 바꿨다. 이 항목이 위 설명과 다르면 이 항목이 우선한다.
- 보고서 전환기는 보고서 고유색 막대+제목+상태 칩(점+글자, 초안은 앰버·공유 완료는 초록)을 담은 카드 탭이다. 선택된 카드는 잉크 외곽선. 마감 지도 줄에는 7칸 진행 막대(`StepBar`)가 붙고 "행사 마감" 탭에서는 줄 전체 폭으로 펼쳐진다.
- 문서 표지는 큰 제목, 상태·집계 기준 시각 알약. 섹션 제목 앞에는 보고서 색 세로 막대. 참가·입장은 입장률 링(`RateRing`)+등록·누적 입장·현재 입장 숫자 타일을 먼저 보여 주고, 기존 한 줄 텍스트는 접근성용(`sr-only`)으로 남긴다. 숫자가 검증되지 않으면 타일 없이 기존 문장을 그대로 보인다.
- 그룹 구성 막대의 전용 3색(series 토큰)은 폐기했다. 범주는 잉크 농도(진함→연함)와 비율(%)로 구분하며, 이 화면의 도형은 잉크+중립 하나의 색조다(`--series-*` 토큰은 tokens.css에 남아 있으나 화면에서 쓰지 않는다).
- 참여 콘텐츠는 행마다 이름·막대·건수(0건은 흐리게), 만족도는 큰 평균 점수+5칸 게이지, 항목마다 평균 막대. 원래 텍스트 줄은 그대로 있다.
- 오른쪽 레일의 결과 분석은 입장률 링+큰 숫자, 3칸 숫자 타일(승인 대기만 앰버)이다. 실행 영역은 주 동작 하나(오렌지)+내용 편집(secondary, 연필 아이콘)+닫기(ghost)이고, 내보내기는 구분선 행 목록, A4/발표용 전환은 잉크 세그먼트 컨트롤(오렌지 아님)이다. 긴 안내문은 `<details>`로 접었다(JSON 원본 범위 안내만 항상 보임).
- Reopened 2026-11-20 (디자인 시스템 적용, 업무 점검 "급한 행사·오늘 일정이 목록 속에 묻힘"): the list is regrouped as the running-event card, then **지금 챙길 행사** (ink count pill: other running events, today, tomorrow, or approvals waiting, never a closed event; ordered today, tomorrow, then the most approvals waiting, then date), then 다가오는 행사 and 지난 행사. Stage and countdown are the shared `StatusPill` (stage: green running, blue preparing, grey closed; amber is kept for approvals waiting; today and tomorrow an ink pill and the date tile itself turns ink); the approval follow-up is the amber `StatusPill` "승인 대기 n명 처리 ›", and the running card carries the same link under 운영 현황 열기. Empty and filtered-out states are `ConsoleEmptyState`. Sizes, radii and weights are tokens (400/600/800). The create dialog keeps its A3 composition and only its type, radii and weights moved to tokens.

Reopened 2026-11-20 (디자인 시스템 적용, C1): the report document stays the centre and the rail now puts the actions first (공유 완료로 표시 / 새 버전 만들기, 내용 편집, 내보내기, 보기) with 결과 분석 below, so export is pinned at the right while the document scrolls (the rail is sticky and scrolls inside itself when taller than the window). The analysis counts are the shared `StatCard` (two columns) under the 입장률 lead; report status is `StatusPill` (초안 amber, 공유 완료 green); empty states use `ConsoleEmptyState`. 기간 분석 stays in the header. `reports.module.css` drops the numeric weights, raw sizes and radii in favour of tokens.

## 고객사 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/console/clients/ClientsList.tsx`, mockup option A). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-clients-composition.test.cjs` guards it.

- A flat list under the toolbar: no card, hairline rows. The page title already says "고객사"; the section title stays for assistive technology only and a quiet count ("전체 N개", "검색 결과 n개 / 전체 N개") stays visible. There is no 검색 지우기 button; the search input clears itself.
- A row is the logo (or the name's first letter in a soft square), the name, contact and email, two file states, and an arrow. File state is a dot plus the word (로고 / 사업자등록증; green dot = registered, hollow dot = none) with the state spelled out for screen readers. A row holds no buttons: the name button's `::after` makes the whole row one entry into the drawer. "행사 N건" is not shown; the directory has no such count.
- Tapping a row opens one right-edge drawer (bottom sheet on phones). Managers edit name, contact and email there and manage 로고 and 사업자등록증 beneath the form as quiet text rows (올리기/교체/보기/제거). 제거 stays behind the in-place confirm that names the client. Members without write permission open the same row into a read-only drawer with a 문서 보기 link.
- The page's orange actions are 고객사 등록 and the drawer's 저장. Cancel, 파일 확인 그만두기 and 제거 are ghost; the secondary ceiling for the screen is 2 (서버 처리 확인, 같은 파일 요청 다시 확인).
- Files wait for a saved form: while fields differ from their opening values the file rows are disabled with a one-line note. Starting an upload or confirming a removal closes the drawer first so that the recovery panel and result messages are on the page, never behind the scrim.
- Save, upload, link, removal, receipt recovery, same-request retry, the write locks and the draft guard are unchanged.

Reopened 2026-11-19 (owner: the screens look plain; improve directly, keep behaviour and the one-orange-action rule):

- Three read-only cards top the list: 전체 고객사, 로고 등록, 사업자등록증 등록 (32px counts with a share-of-all bar, computed from the loaded clients). Search is a round field with a magnifier; 고객사 등록 carries a plus.
- A row is still flat with hairlines and no controls, but the initial sits in a 48px tinted tile (five soft tones picked from the name) and each file state is a pill: green-tinted with a green dot when registered, a hollow dot on a soft pill when not. The word and the screen-reader state are unchanged.
- Reopened 2026-11-20 (owner: 카드 띠도 개수 탭으로): 카드 띠 → 개수 탭. The three read-only cards are count tabs (전체 · 로고 등록 · 사업자등록증 등록) that now also filter the loaded list locally together with the search. Shared component `console-ui/CountTabs` (segmented control, pill count badges, ink fill when chosen, amber badge only for waiting work, scrolls inside its own box on phones). Big-number cards and rings stay only on 운영 현황, 현장 모드, 결과 보고서 and 기간 분석.
- Reopened 2026-11-20 (디자인 시스템 적용): the initial is the shared `ConsoleAvatar` (lg; a client's own logo keeps a white hairline tile), file states are `StatusPill` (green with a dot when registered, grey when not; the words stay), the result count moves to the end of the count-tabs row, and "no clients" and "nothing matches" are `ConsoleEmptyState` (the second with 필터 초기화). The drawer file rows show the same state pill beside 로고 / 사업자등록증 and drop the repeated "등록 안 됨 ·" prefix. Rows are still flat, hold one name button and open the same drawer.
- Reopened 2026-11-20 (공용 부품 보강): 고객사 자체 로고도 `ConsoleAvatar`(`size="lg" src`)가 흰 헤어라인 타일로 그린다. 행의 지역 로고 타일(`.clientLogo`)은 없어졌다.

## 팀·권한 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/console/team/TeamWorkspace.tsx`, mockup `team-options-b4.html` option A: the three-bar gauge). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-team-composition.test.cjs` guards it.

- Three tabs on the shared `ConsoleSectionNav` (panels stay mounted): 구성원, 행사별 권한 (owners only) and 연동·활동. The toolbar holds only the page's one orange action, 구성원 초대; there is no toolbar label and no standing sentence above the list.
- 구성원 is a flat list, pending invitations first. A row is an initial, name and contact, role (with "쓰기 권한 N개 행사" for 조직 구성원 when the viewer is the owner), a state word (대기 중 / 사용 중지) and an arrow. A row holds no buttons: the name button's `::after` makes the whole row one entry into a drawer. An unknown invitation queue reads "대기 중인 초대를 확인할 수 없습니다.", never "없습니다".
- The member drawer is docked beside the list on wide screens (a sheet on phones), so the shell's recovery notice stays reachable while a role request is unsettled. It holds 조직 역할 (each role with one line on what it can do, plus the existing confirm/retry panel), 현장 배정 for active staff, and 계정: 비밀번호 재설정 (closes the drawer, then opens its own dialog) and 소속 사용 중지/다시 활성화 with their inline confirms. Closing or choosing another row goes through the role panel; an in-flight request blocks it, an unknown one asks first.
- 행사별 권한 shows one gauge row per 조직 구성원 for the chosen event: a name for the level plus one plain sentence, with three bars repeating it. Levels: 전체 (3 bars, stored as `["all"]`), 설정 제외 (2, every scope but `settings`), 직접 설정 (1, "N개 범위만 바꿀 수 있어요") and 읽기 전용 (0, `[]`). A person not yet on the event reads 배정 전.
- Tapping a row opens a drawer with the levels as cards (each with an eight-segment preview), 설정 제외 marked 추천 as guidance only, and 직접 선택 which unfolds the eight scopes in three groups. One orange 권한 저장. Pending saves freeze the event picker, the levels and the scopes, keep the drawer open and replay the same request; unsaved edits ask before closing.
- Server permission model, command ids, receipts, retry replay, last-owner rules and the draft guard are unchanged; only the presentation moved.

Reopened 2026-11-19 (owner: the screens look plain; improve directly, keep behaviour and the one-orange-action rule):

- The three tabs are a segmented pill control (ink-filled choice). 구성원 opens with a status strip from the loaded accounts: 전체 구성원 with a role-share bar and legend (조직 소유자 ink, 조직 구성원 blue, 현장 스태프 green), 대기 중인 초대 (owners only, the single amber card when above zero) and 사용 중지.
- Rows stay flat hairline rows with one control, but the initial is a role-tinted circle (owner ink, member blue, staff green, invitation dashed), the role is a pill and 대기 중 / 사용 중지 are tinted pills. 구성원 초대 carries a plus. The gauge bars are rounder and thicker; the drawer, role flow and write contracts are unchanged.
- Reopened 2026-11-20 (owner: 카드 띠도 개수 탭으로): 카드 띠 → 개수 탭. The status cards and role-share bar are one slim summary line (전체 구성원, role counts with dots, 대기 중인 초대 in an amber pill for owners, 사용 중지); it summarises, the list is not filtered by it.
- Reopened 2026-11-20 (디자인 시스템 적용): the summary line is `CountTabs` (전체 · 조직 소유자 · 조직 구성원 · 대기 중인 초대 for owners, amber when any · 사용 중지; 현장 스태프 is not a tab since 2026-12-02) and the tabs now narrow the people list locally (대기 중인 초대 shows only the invitation list; no API, 전체 is the default so every row and drawer entry is present on first paint). Avatars are `ConsoleAvatar` (invitation amber, member blue, staff green, owner and stopped neutral), roles are `StatusPill` (owner ink, member blue, staff green), 대기 중 is the amber and 사용 중지 the grey pill with a dot, and all empty or unknown-queue notices are `ConsoleEmptyState` (an unknown invitation queue is the soft-error kind). Rows keep their single name button, ids and the docked drawer.

## 명단 가져오기 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/console/events/[id]/participants/import/ImportWizard.tsx`, mockups `import-simple.html` and `import-simple2.html`). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-import-composition.test.cjs` guards it. It opens as a wide dialog from the roster and also stands as the `/participants/import` page.

- Two screens, no step line. First a drop area (one dashed region around the real file input, 파일 선택 as its mirror, 양식 CSV 받기 as a quiet link beside the format line). Then one review screen. The section titles stay for assistive technology only.
- The review answers in one sentence of numbers: a green card with "등록할 수 있어요", the big count, a distribution bar (바로 등록 / 확인 필요 / 제외) and its legend, then the first three people as initial, name, company and phone ("이렇게 등록돼요", 외 N명). Phones show as 010-1234-5678 for display; the stored value stays the digits.
- Problems are tinted cards, not table rows: a warning card names the 연락처 확인 rows (chips, the rest folded) and holds the confirmation checkbox that gates the commit; a danger card says "N행은 등록하지 않아요" and unfolds the file row and reason of each excluded row (first 50) in place. Excluded rows are not imported; the operator fixes the original file and imports again.
- Columns are matched without a step. Header words (성명, 휴대폰, 회사/부서 and the English equivalents) and, for phone and email, what the first rows look like, pick the file column; a name column is never guessed from values. The match is one line of chips, each a select that changes the column in place (TXT keeps its fixed order). The event's own extra form fields (식사 선택, 요청 사항 ...) join the same chip line when the file has a column titled like the field (owner decision 2026-11-18): they are found only among the columns the four standard fields did not take, a bad answer is a row error by file row, a required field with no column never blocks the rows (a quiet info line says its answers stay empty), and TXT offers none. When a required column (이름 or 연락처) cannot be matched, the review is replaced by "어느 열이 이름인가요?": the unused file columns with sample values as a radio list, chosen once.
- The only orange action is "N명 등록" (the footer of the dialog; below the content on the page). An uncertain write turns it into 같은 요청 다시 시도 beside a secondary 서버 처리 확인; 파일 바꾸기 and the chips lock while a write is pending or uncertain. After a commit the success notice stays and the stage offers 다른 파일 가져오기 and 참가자 명단 보기 (the page: 참가자 목록으로).
- Parsing limits (1MB, 1,000 rows, first sheet, 256 columns), the consent line (승인 검토 없이 참가 확정, 동의 기록은 생성하지 않음), command id reuse, receipts, the draft guard and the permission and stage gates are unchanged; only the presentation and the column match moved.
- Reopened 2026-11-20 (디자인 시스템 적용): a three-step line (파일 선택 · 열 연결·확인 · 등록 완료) sits above the screen, so the import is no longer a step-less two screens. Auto-fixed contacts (restored leading 0) fold into one closed row ("자동으로 맞춘 항목 N건") that opens to the same list; the result card's big number is now a headline-size number. The sample rows use `ConsoleAvatar`. The only orange action is still "N명 등록".

## 스태프 현장 화면 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/staff/StaffEventWork.tsx`, mockups `staff-viewfinder.html` for the look and `staff-field2.html` for the flow). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-staff-field-composition.test.cjs` guards it. It is the phone screen for desk check-in and booth stamping.

- A dark column: a quiet top bar (back, event name, one ⋯ menu), the desk or booth select as the title, the camera as the stage, and a short white bar under it. Nothing is fixed or sticky; the bar is in normal flow.
- The camera is `CameraScan variant="field"`: it fills the stage, stays open after a detection (the next person is scanned without restarting it), keeps the screen awake and offers the torch where the device has one; sound and vibration have a round toggle beside it. While a result shows or a request is in flight the scanner is suspended; the code that was just read is ignored while it stays in front of the lens and for 3 seconds after. The attendee booth camera keeps its one-shot behavior.
- The bottom bar holds three quiet buttons (코드 입력, 명단 찾기, 최근 처리; 경품 조회 on an exit desk) and no orange. The only orange is "카메라 켜기" while the camera is off, or the one button a result needs. There is no standing recent list or form under the scan.
- A result is the stage's colored face with a round badge by shape, a kicker, and the name at 40px. A plain success has no panel: it hands itself back after 1.5 seconds or on a tap, with a sound and vibration, and keeps only "잘못 스캔했어요" and 네임택 인쇄 as quiet links. 결과 자동 넘김 can be turned off in the menu.
- Information is not an error: an already-entered ticket (server code `ALREADY_CHECKED_IN`) and a booth limit are a blue face that hands itself back after 3 seconds. The already-entered face adds one quiet line under the message, "이름 · 오후 02:13 입장" (owner decision 2026-11-18): the server sends `details: { name, firstCheckedInAt }` with the refusal, the time is the earliest entry that was not corrected away, and a response without details keeps the plain notice. It is information only: no new control, and the 3-second hand-back is unchanged. A definitive failure (cancelled, not eligible, not found) is red and waits for 확인; "다시 시도" is only for an uncertain or unreadable result. Anything that needs a decision holds: an uncertain result (same-request recheck), attendance or eligibility review, a correction in flight, a direction review, an exit with prizes to hand over (the prize list sits in the bar until each 수령 확인), and an open nametag.
- Lists and forms are sheets (`ConsoleDialog presentation="drawer" stickyChrome`) opened on demand: 티켓 코드 입력, 명단에서 찾기 (the name search; a row's 입장 finishes it), 최근 처리, 기록 정정 (reason chips plus the free text) and 경품 조회. The last scan stays correctable after it hands back: 최근 처리 offers "잘못 처리했어요". A device with no camera says so on the stage and offers the name search.
- A result's buttons live inside its own region (the white bar at the bottom of the colored face: 다음 참가자, 확인, 같은 요청 재확인 with its server check, the prize list), never in the scan bar. The code or name-search sheet stays open while its request is in flight (read-only code, "처리 중입니다") and closes when the result arrives. A plain success or an already-entered notice is one big tap target (its text lets the tap through); every other result takes taps normally. The shared 처리 결과 확인 panel (another window's unconfirmed request) shows in the page flow above the stage, never only inside the ⋯ menu. A rejected prize handout keeps its message and the lookup form open.
- The SELF booth shows its QR on a light stage with one 최근 처리 button. Request ids, same-request recovery, frozen receipts, the draft and leave guards, correction, direction review and the prize contracts are unchanged; only the presentation and the scan loop moved.

Reopened 2026-11-19 (owner: plain; `tests/web-staff-field-composition.test.cjs` asserts the additions below; the flow above is unchanged):
- The 데스크 체크인 / 부스 인증 switch is one segmented pill on a translucent track (chosen = paper fill), not two outlined buttons; the station select is a pill title with a visible chevron.
- The idle stage is a lit viewfinder: a soft radial lift, glowing corners and a slow orange scan line (only for users without a reduced-motion preference).
- The bar's "카메라 켜기" carries a camera glyph (still the only orange); 코드 입력 / 명단 찾기 / 최근 처리 are 72px outlined icon tiles with 14px labels instead of grey chips.
- Reopened 2026-11-20 (디자인 시스템 적용; `tests/web-staff-composition.test.cjs` and `tests/web-staff-field-composition.test.cjs` assert it; flow, copy, ids and recovery are unchanged): the dark column, the white bar and the colored result face keep their look. Type, weight and corners come from `tokens.css` (`--text-*`, `--fw-*`, `--r-*`); the "paper on ink" tints, the 28px sheet corner and the two room-scale result sizes (name 2.5rem, verdict 1.5rem) are named once as `--fld-*` at the top of `staff-event-work.module.css` because the shared tokens have no dark-surface scale. States share one rule: an icon, words and a tone (ok green, warn amber, danger red, info blue), never colour alone. Messages above the stage are `StaffNote`, row states are `StaffPill` (the shared `StatusPill` plus an icon), the desk-direction card carries a warning mark, and the loading/missing-assignment states stay on ink instead of landing as white cards. The ⋯ button keeps a light wash, not a light face, while hovered or open.

Reopened 2026-11-25 (owner: 노트북 데스크; `tests/web-staff-laptop-desk.test.cjs` asserts it). The phone column is unchanged except that the result names the company and group, and "이미 입장" shows the name large with the sentence quiet. An operator with the field permission opens any desk without an assignment; the back link returns to the console. A confirmed desk and direction stay in this tab's address (never device storage), so a reload does not ask again and a changed direction still does. A USB scanner works with no field focused. From 1024px the screen adds a white side panel (people inside, the last entries, "입장하면 명찰 자동 인쇄", paper size, the silent-print note), the bar becomes one row, and a result stays until the next ticket while the camera is off. On that wide desk screen "카메라 켜기" is one of the quiet tiles, not the orange primary (owner question 2026-11-25: the camera is only the fallback when there is no scanner).

Reopened 2026-11-29 (owner: 스태프 흐름 개선 1~3호; `tests/staff-flow-improve-20261129.test.cjs` and `scripts/web-staff-flow-improve-audit.cjs` assert it; request ids, receipts, locks and recovery are unchanged):
- A plain success while the camera runs is a band over the top of the camera (check badge, name, "소속 · 입장 처리됨", 네임택 인쇄 for a walk-in at a desk that prints name tags) for 3 seconds or until the next ticket replaces it; the camera keeps reading, so no wait or tap. "잘못 스캔했어요" lives in 최근 처리 while the band shows. Anything that needs a decision (failure, already entered, correction, prize hold, direction review, name tag print in progress) still takes the whole stage and pauses the camera, as does a plain success with 결과 자동 넘김 off or with the camera off.
- On the first visit (or after a changed direction) where the bar's main action is 카메라 켜기, that one button confirms the direction and opens the camera: "입장 받기 시작 · 카메라 켜기" (or "퇴장으로 바꿔 시작" when the direction changed, with "이전에 확인한 방향은 …, 현재 방향은 …" above). It never submits a scan and never starts the camera when the latest direction differs from the one shown. Where there is no such button (no camera, laptop or console desk, a result still held) the review box and its 업무 확인 button stay.
- 명단에서 찾기: a row's own secondary 「입장」 (「퇴장」 at an exit desk) finishes the check-in in one tap; the select step and the identity checkbox are gone. A same name and company twice, a missing company or anyone not 참가 확정 stays disabled with the 책임자 확인 path. The server still re-checks identity (`MANUAL_IDENTITY_CHANGED`). The explanatory sentences fold under 「도움말 더 보기」.

Reopened 2026-11-25 (owner: 참가자가 안내판 QR을 찍는 흐름, A안; `scripts/web-venue-arrival-audit.cjs`). On the wide entry desk the side panel is the waiting list ("기다리는 사람"), and while no result or camera is showing the stage is the next person large with one primary ("건넸어요 · 입장", "승인하고 입장", or "입장 처리" at a desk without name tags), quiet 다시 출력 and 취소 beneath. A handover confirms for 1.6 seconds and moves on. Review cases are amber and print nothing. Name tags print one at a time by themselves (on by default); "휴대폰 연결" shows a QR that opens this desk on a staff phone in line-scan mode, where a scan sends the person to the desk instead of admitting (also a switch in the ⋯ menu).

Reopened 2026-11-25 (owner: 필요한 보완 모두 진행). Below 1024px a desk without name tags shows the same next-person card on the stage and a quiet "기다리는 사람 N명" button above the input tiles, which opens the list as a drawer. A card that changed because another device handled the person keeps its buttons off for 1.5 seconds with one line saying so; namesakes carry one warning line. `scripts/web-venue-arrival-audit.cjs`.

Reopened 2026-11-29 (owner: 운영 흐름; `tests/web-staff-field-composition.test.cjs` asserts it): a 승인 대기 hold on a desk request that may actually approve (AGENCY, or a MANAGER holding `participant.status`) now says 승인이 필요합니다, shows the person's name and company, and adds a secondary 「명단에서 승인」 that opens `/console/events/:id/participants?status=PENDING&q=이름`; the primary stays 「다음 참가자」. The name roster's 승인 대기 row shows 「승인 후 입장」 with the same link for those operators instead of a dead disabled 입장. Plain staff scans keep today's generic card and 「행사 책임자에게 …」 copy, and the server never auto-approves.

## Product component boundary

Astryx supplies the production theme, actions, icon actions, links, labeled text fields, headings, sections and feedback. `app/ui/ProductButton`, `ProductLink`, `ProductInput` and `ProductNotice` keep the product-facing contract small. The production theme in `apps/web/src/themes/eventouch/` aliases `tokens.css`; generated theme files are rebuilt, not edited. The product explicitly uses light mode and Pretendard. The isolated design-review pilot is not a runtime dependency.

Primary actions use the contrast-safe orange fill with white text. Secondary actions remain neutral; ghost actions handle quiet utilities and contextual navigation. Destructive intent uses the Astryx destructive variant. Refresh is an icon action with an accessible name, a persistent touch target and loading feedback that retains focus. State foreground/background pairs switch together rather than interpolate through low contrast.

Native disabled and ARIA-only disabled are different contracts. A native disabled control retains its HTML semantics; a busy action stays focusable and rejects repeat activation. Keep original request gates, form payloads, receipts and unknown-outcome recovery in the existing domain owner. Shared components do not add automatic writes or a second async controller.

Native controls remain where browser semantics matter: file/date/number inputs, select/checkbox/custom submitted values, compound password controls, camera/canvas/QR, file downloads and print output. Explicitly labeled controlled text inputs use Astryx where compatible. External labels and native form associations are not replaced with hidden synthetic submissions. Customer-published attendee colors and menus remain a separate theme boundary.

The console uses task-specific workspaces, not a uniform card grid. The overview places actionable work before supporting metrics; roster controls stay beside selection; reviewed sends and publication remain separate from composition. Tab and dialog controllers preserve mounted state, keyboard behavior and guarded exits.

CSS layer order is declared before vendor imports. Native document/form base rules precede Astryx; legacy layout rules and product adapters have explicit later layers. CSS Modules own domain layout. Do not revive global button paint rules for migrated components or load an unused default theme font.

## 참가 신청과 입장 티켓 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/event/[slug]/` page, `register/`, `ticket/` and `ticket/recover/`, mockup `attendee-ticket-b2.html`, direction "입장 패스 B"). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-attendee-entry-composition.test.cjs` guards it.

- The ticket is a pass held up at the desk. Its band carries the state by color (참가 확정 green, 입장 중 blue, 승인 대기 and 확인 필요 amber, 신청 취소 red) and the name at up to 40px; the QR below is the largest object (up to 340px wide, with the four-module quiet zone kept), then the event name and date, then two quiet utilities (참여 콘텐츠 보기, 상태 다시 확인). The recheck is orange only when there is no QR to show.
- A fresh signup shows one dark receipt line above the pass ("신청이 완료되었습니다. 이 화면이 입장권입니다.") once; reload or a shared link never replays it. The screen stays awake while the QR is shown (`useScreenWakeLock`, where the browser supports it) and a line asks to brighten it; a browser cannot set brightness itself. A connection failure keeps the QR visible with its notice, as before.
- The registration form is a short sheet: a lead line under the event name (the outcome copy is unchanged), large 52px fields with a quiet (필수)/(선택), only the field to fix turns red with its message beneath, and a sticky submit that stays in reach with the keyboard up. The "신청하면 어떻게 되나요" and "누가 참가하나요" headings stay for screen readers. A focused field keeps room below it for its hint and error. The phone is not reformatted while typing: the value is also the verification grant and is sent as typed.
- The event guide is the attendee home's own design with the registration card in the ticket-card slot (owner decision 2026-11-19; `apps/web/app/event/[slug]/page.tsx`, mock `public-event-layouts.html`, shared parts `HomeHero`, `home-layouts.module.css`). When and where are icon blocks (calendar with the date, time and a "D-n" chip for an upcoming day; pin with the venue name and address), each only when the page publishes it; the page's intro line follows them. The card is a link, as the home's ticket card is a button: an open event offers "참가 신청하기" with the stage and "접수 중"; a tab holding a ticket for this event, or a browser that remembers applying on this device, offers "내 티켓 열기" first, and another participant can apply in a separate tab. When intake is closed the same slot reads "이미 신청했다면 내 티켓 찾기" with "현재 신청을 받지 않습니다" (a quiet closed card where recovery is unavailable). The poster layout keeps the home's own composition (the ticket-card slot, two icon tiles, round shortcuts to the published sections); the tile and photo layouts read as plain cards instead (owner decision 2026-11-19): under the banner one white summary card holds when and where as icon rows and the one full-width primary action with its status, with no floating ticket card, tiles or shortcuts, and the sections follow as plain cards. every layout then lists 공지 (an icon beside each notice, a filled icon for a pinned one), 프로그램 (date tabs; each session is a card with a tinted time block, a place pin and a speaker icon), 부스 지도 and 오시는 길 (a large pin, the place, the copyable address and a "지도에서 보기" button to a map search) as white cards, and ends with quiet link rows (참가자 홈, 이미 신청했다면 내 티켓 찾기). A tab that holds someone else's ticket still reaches recovery from those rows.
- Finding a ticket again (연락처 → 인증번호) is one large field and one primary action; the rest are quiet. Registration, ticket, recovery and verification contracts (same-request retry, bearer in memory and one navigation, cleaned address, unconfirmed result recovery, 404 and transport-failure rules) are unchanged; only the presentation and the pass order changed.

Reopened 2026-11-19 (owner: the real service screens look plain; `tests/web-attendee-entry-composition.test.cjs` asserts the new composition):

- The ticket, the application and the recovery page sit on the event's own ground (the home's `backgroundColor`, with its readable ink) in a 520px phone column, the same trick as the attendee home, so a wide screen shows the event's color on both sides. The pages read the published look through `event-theme.ts` (`loadAttendeeTheme` on the server, `readAttendeeTheme` for a response that already carries the workspace); a failed read falls back to the default look.
- The ticket is a white pass: the event's own banner first (`EventBanner`: picture, gradient or solid fill with a scrim under the text of a picture; "내 티켓" is a chip on it and still the page's `h1`), then the band that carries the state and the name (a solid state pill, the name at up to 42px, the company), a dashed stub with two notches cut in the ground color, the QR (same size, same four-module quiet zone, white), a "화면을 밝게" pill, when and where as two icon rows (`EventFacts`: same group label, `<time>` and "오시는 길" link as before), one primary "참여 콘텐츠 보기" and the recheck as a ghost utility, and a quiet footer about this tab's storage. Without a QR (승인 대기, 대기 명단, 신청 취소) the same pass shows the facts, one plain sentence and the recheck as the primary. Printing hides the ground, shadow, stub and actions.
- Missing and failed ticket states and the recovery page are white cards on the same ground with an icon tile; the actions and copy are unchanged.
- The application is one white sheet: the banner with the event name (`h1`), when and where, one soft line for what happens next, then numbered sections (1 참가자 정보, 2 연락처 인증 when required, then 정보 수집 동의) and the sticky submit. A yes/no field is one tappable row; consent is a quiet panel with its own tick row. Closed intake and unavailable verification keep the same sheet. The sheet has no overflow clip so the submit bar keeps sticking.

- Reopened 2026-11-20 (디자인 시스템 적용, attendee A1/A2; `tests/web-attendee-entry-composition.test.cjs`): every attendee screen is wrapped in `AttendeeSurface` (`attendee-look.ts` picks the look). **a1** is a white ground (a white or near-white `backgroundColor`) with the event's published 강조색 as the accent (buttons, chips, icon tiles, progress); **a2** switches on by itself for any other ground color in 참가자 페이지: that color is the ground, cards are white, and the strong action is a white pill. An untouched page stores the product default sky blue, so existing events keep their customer sky ground as a2 (`scripts/web-white-product-audit.cjs` pins it). No setting and no server change. Ink on every ground and accent follows the shared 4.55:1 rule (`event-palette`), checked on blue, yellow, near-black and green events at 390 and 320px.
- The ticket's next step (참여 콘텐츠 보기 alone with the QR, or 상태 다시 확인 alone without one), the registration submit and the recovery buttons are the `BottomAction` bar fixed to the bottom of the 520px column; the submit stays inside its form. With the QR the bar holds one button only and the banner strip is the short one, so the whole QR stays above the bar on a 390x844 phone (measured: 0px covered; a second button in the bar covered 44px of it); 상태 다시 확인 is a quiet ghost button under the facts. Loading, missing, failed and unusable-ticket messages and the registration errors are `AttendeeStateMessage`; the ticket's QR size, quiet zone, state band and print style are unchanged.
- The registration form shows `AttendeeStep` (1/2 or 1/3: 참가자 정보, 연락처 인증 when required, 정보 수집 동의) that follows what is still open; every section and field stays on one page, because splitting them would hide required fields from native validation and the focus-to-field recovery, and the phone verification flow is unchanged. Fields are 56px soft inputs with a visible border.

- Reopened 2026-11-20 (디자인 시스템 적용; `tests/web-home-layouts.test.cjs`): the three compositions, the banner kinds (`HomeHero`) and the home color settings are unchanged. The landing and the event guide are `AttendeeSurface` pages (a1 white, a2 the chosen ground): the ticket card carries a ticket tile, an entry line ("QR로 바로 입장") and the event-color "열기" pill; menu tiles and rows are quiet soft cards with accent icon tiles (white cards on an a2 ground); group and section titles are `AttendeeSectionHeader`; empty, error, need-ticket and "not offered" states are `AttendeeStateMessage`. The console's guide preview (`ContentPhonePreview`) renders the guide pieces without a surface and keeps the earlier white-card look until it wraps them in `AttendeeSurface`.

Reopened 2026-11-25 (owner: 현장 도착 접수). `/event/[slug]/arrive?desk=` is the page a desk poster opens: the event ground, one white sheet and one orange button. A browser that signed up sees its name and "도착 접수"; another phone enters name and phone number, with "현장 신청" beneath. The result is a pass (green waiting, amber review, blue entered) with the name large; only the browser holding the ticket shows its QR for the desk scanner. An on-site signup from the poster lands on that pass.

## 신청 항목 편집 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/console/events/[id]/settings/fields/`, mockup `fields-options.html`, option A "폰 미리보기 + 평면 목록"). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-fields-composition.test.cjs` guards it.

- A flat ledger of fields beside a redraw of what the attendee will see (`FieldsPhonePreview.tsx`, sticky on wide screens, below the editor on narrow ones). The preview is decorative (`aria-hidden`, `inert`): it follows the draft as typed, so a new or renamed field shows before it is saved; it must be updated when the real form (`event/[slug]/register`) changes.
- A row is its name as the one button (its hit area covers the row, so its accessible name still contains its visible text), a quiet type line, a 필수/선택 dot and two icon-only move buttons. Exclusion no longer repeats on every row: it is "이 항목 제외" inside the editor, with its confirm directly under the editor. 이름 and 연락처 stay required and cannot be excluded.
- One orange at a time: "항목 추가" while idle, "항목 저장" while editing (add is blocked then); the preview's button is grey. The draft state is one pill ("게시 안 된 변경 있음", "아직 게시 전", "게시된 양식과 같음"); publishing stays in 참가 접수. The input type is a choice group, not a select.
- Moves stay one step at a time and every save, move and exclusion is its own command, as before. The same-request recovery, conflict notice, receipt check and abandon flow, and their copy, are unchanged.

Reopened 2026-11-20 (owner: 미리보기를 모바일 껍데기 시뮬레이션으로, 실제 신청서를 따를 것):
- The preview is the real registration sheet inside the shared `DeviceFrame` phone: the published event banner (`EventBanner`), when and where (`EventFacts`), then numbered sections 참가자 정보, 연락처 인증 (only when the event asks for a phone check) and 정보 수집 동의 (only when a consent notice exists), on the event's ground color. The field being edited scrolls into view and stays outlined. Still decorative (`aria-hidden`, `inert`), still no second orange.
- Reopened 2026-11-20 (디자인 시스템 적용): 항목 행은 `ListRow`(이름 버튼의 `::after`가 행 전체를 누르는 대상으로 유지), 필수/선택과 게시 상태는 `StatusPill`(필수=잉크, 선택=중립, 게시 안 된 변경=앰버, 같음=초록), 섹션 제목은 `heading="rule"`. 폰 미리보기·편집 패널·쓰기 계약은 그대로.
- Reopened 2026-11-20 (공용 부품 보강): 항목 행은 `ListRow cover`+`ListRowOpen`이다(이름 버튼의 `::after`가 행 전체를 덮고, 순서 버튼은 그 위에 남는다). 지역 `.rowOpen`·`z-index` 처리는 없어졌다.

Reopened 2026-12-01 (owner: 불필요한 머리·중복 문구 제거): 신청 항목에서 "항목 관리" 소제목(스크린 리더용 영역 이름으로만 남김), 항목 변경·필수 항목·기존 답변 설명 두 문단, 미리보기 위 "게시됨 N회"와 폰 아래 캡션을 없앴다. 게시 상태 알약("게시된 양식과 같음" 등)은 제목 옆으로 옮겼고, 기존 답변 보존 안내는 항목 제외 확인에만 남는다. "현재 게시본 / 게시할 초안" 전환, 폰 미리보기와 평면 목록 구성은 그대로다.

## 참여하기 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/event/[slug]/engage/`, mockup `engage-options.html`, option B "행사 색 위의 탭과 카드"). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-engage-composition.test.cjs` guards it.

- The page sits on the event's own home color (`pageExperience.published.homeStyle.backgroundColor`, the same source as the attendee home) with the readable ink (`readableInk`) for the header; program cards stay white so they read on any ground.
- Programs are grouped by kind (투표, 퀴즈, 만족도, Q&A, 사진 공유, 게시판, 추첨) under pill tabs shown only for kinds the event has and only when there is more than one. An unfinished poll, quiz or survey is an orange dot on its tab. A `?program=` link opens the tab of that program. Within a tab the first program is open and the others stay collapsed, as before.
- A program's state is a chip in its header (참여 가능 blue, 제출 완료 green, 제출 확인 필요 amber, 종료 grey). Choices are hairline rows with the radio on the text line (the card's label rule used to stack it above the text); score choices turn ink when picked; the submit is the one orange. The one-time notice is a dark line and clears when the tab changes.
- A voted poll shows the counts it already publishes as bars with its own choice marked (the choice is known only in the session that voted); the counts before voting are shown as before.
- Submit, same-request recovery, content-version conflict, receipt check, question edit and like, photo upload and the approval-pending note are unchanged. The footer links are quiet text links.

Reopened 2026-11-19 (owner: the real service screens look plain; `tests/web-engage-composition.test.cjs` asserts the new composition):

- The header is the event's published banner (`EventBanner`, the event name is the page `h1`) in a 520px phone column on the event's own color; the wordmark and "참여 콘텐츠" sit above it.
- A progress card follows the notices for an approved attendee: "참여 n/m" with a plain ink bar, counting the poll, quiz and survey programs the attendee can answer (open, or already answered) against their own submissions; at n = m it reads "모두 참여했어요". It shows nothing when the event has none.
- Kind tabs carry a line icon and keep the orange dot for unfinished programs; every program card opens with a soft kind icon tile before its title.
- The way out is one quiet list (참가 메뉴로, 내 티켓으로 이동, 행사 안내로) with arrows, tinted from the page's own ink so it reads on any ground; the radio and checkbox controls take the brand color.

- Reopened 2026-11-20 (디자인 시스템 적용; `tests/web-engage-composition.test.cjs`): the page is an `AttendeeSurface` (a1 white ground, a2 the event's own ground, the same rule as the entry screens). Programs to do lead; a finished poll, quiz or survey and a closed program fold into one "완료한 참여 n개" list under them (taken once when the page opens, so a program answered now keeps its "제출 완료" feedback in view; the list opens by itself when nothing is left to do, and a `?program=` link still opens its own program, folded or not). The kind tabs are soft pills (a solid white pill on an a2 ground), the loading, ticket-missing and error screens are `AttendeeStateMessage` with the next step in a `BottomAction`, and the way out is `AttendeeListRow` rows in one soft card.

- Reopened 2026-11-29 (owner: 운영 흐름 2-3; `tests/web-engage-composition.test.cjs` asserts it): a draw winner sees their own card above the plain winners line — 「당첨」 chip, 「축하합니다, 이름님」, program name · 현장 수령, 「경품 지급 데스크에서 이 화면을 보여 주세요.」 It appears only when the server's attendee-scoped projection marks the row `mine` (the stored winner id matched this tab's ticket). Names alone never open it, so a namesake sees only the plain line. The 룰렛 「내 당첨 경품」 card keeps its own grammar; this is the stage-draw counterpart in the same seat.

## 행사장 대형 화면 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/screen/[slug]/`, mockup `screen-options.html`, option A "어두운 무대"). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-venue-screen-composition.test.cjs` guards it.

- Every scene except the draw sits on the product's stage ink (`board-stage.module.css`, fixed full screen like the draw stage); the draw keeps its violet and gold stage (see 추첨·투표 확정 구성). Type is sized for a room: the title at up to 116px and body at up to 67px on a 1920 screen, with the event name, date and venue as the only small lines. The footer shows the venue only.
- A poll is one row per option (name, bar, count); the leading option's bar is orange and the others white, with a "투표 진행 중" pill and the total. Counts are the public aggregates, as before.
- The program lists time, title and place. The session in progress is orange with "진행 중": it needs a start and an end on a known day (a missing day takes the event's date) and is read as the venue's local time against the server's clock (the offset from the response's `Date` header, refreshed on every poll and re-evaluated every 30 seconds), so a screen with a drifting clock highlights the right line. Row size follows the number of sessions shown so ten still fit.
- Selection rules (the operator's choice first, otherwise a rotation of what exists), quiz answers only after reveal, four questions and six photos at most, words only for notices, the "연결 확인 중 · 마지막 화면입니다" notice and reduced-motion handling are unchanged, and so are the class names the audits read (`.display-frame h2`).

Reopened 2026-11-19 (owner: plain; `tests/web-venue-screen-composition.test.cjs` asserts it; markup and the pinned sizes are unchanged):
- The stage gets depth: a brand-orange glow from the top-right corner, a short orange mark above the event name, the wordmark's orange E, the date in a pill, and a venue footer with an orange dot over a hairline.
- The program is a ledger with padded rows and white times; the session in progress is a lit orange band (since 2026-11-20 with a full brand ring, not a left bar) and white title. A poll's leading count is orange like its bar; bars are fully rounded. Questions sit on a faint panel.

Reopened 2026-11-20 (디자인 시스템 적용; `tests/web-venue-screen-composition.test.cjs` asserts it; scenes, selection rules and room-scale type are unchanged):
- Colours, radii and weights come from `tokens.css`; the clamp() sizes stay because the shared `--text-*` scale stops at 34px and a hall is read at 3 to 5 times that. The draw stage keeps its violet and gold palette, now named once in the block at the top of `draw-stage.module.css`.
- The stale notice carries a mark and the same words; loading, event not found, load failed and "output is off" are one dark stage (a tone-colored icon tile, a headline and one line) instead of a white card, so a failure never flashes a projector.
- The two one-sided accents of the stage are gone (side-tabs): a question is one rounded card with a full brand-tinted 1px border and a faint wash, and the session in progress is the lit band with a full brand ring instead of the left bar. The live row still says "진행 중" in its words and keeps its orange time, so it never relied on the bar. Padding, row heights and the room-scale type are unchanged (`tests/web-venue-screen-composition.test.cjs`).

Reopened 2026-11-24 (owner: 참여형 장면에 QR 카드; `tests/web-venue-screen-join-card.test.cjs` asserts it; mockup `locked-five` option A):
- A scene the room takes part in from a phone (poll, quiz, Q&A) puts a white card on the right: the attendee page QR at about 30% of the screen height (readable from the back row), the two-line instruction "휴대폰 카메라로 스캔해 참여하세요", and the address in small room-scale type under it. The scene stays in the left column with its markup and sizes (`.display-frame h2` included). The address is the current `/event/{slug}` page on `EVENTOUCH_PUBLIC_URL` (else the origin the screen is open on); no short address exists.
- Notices, program, photos, the venue frame, idle and the draw (violet and gold stage) carry no card. Stage colour, room-scale type, the selection rules, quiz answers only after reveal and the stale and offline notices are unchanged. Until the address is known, or if the QR cannot be drawn, no card shows and the scene is exactly what it was, so taking part is never blocked.

Reopened 2026-11-29 (owner: 운영 흐름 2-2; `tests/web-venue-screen-composition.test.cjs` asserts it): an open quiz goes on air as its problem scene — the title, the join QR card, 「퀴즈 진행 중」 and 「폰으로 참여하세요 · N명 응답」. The count is the public aggregate (who-free, like the poll totals); the answer never renders here because the public projection withholds it until revealed. The output picker offers it as 「퀴즈 문제 · 제목 (참여 중)」 beside the revealed 「퀴즈 정답 · 제목」; a closed, unrevealed quiz is neither scene and the server refuses it. The 유휴 first choice stays 「자동 순환 (공지 · 프로그램)」.

Reopened 2026-12-01 (owner: 같은 질문 무대와 더 큰 QR): 진행 중인 퀴즈를 바로 공개할 때 관객 화면은 같은 질문·QR을 유지하고 상태 및 응답 안내 자리만 정답으로 바꾼다. 퀴즈의 QR은 화면 높이의 약 32%를 쓰며, 공개 뒤에도 같은 주소의 행사 페이지를 열 수 있다. 응답만 마감해 아직 정답이 없으면 저장 출력은 바꾸지 않고 기존 자동 순환을 보여 준다. 다른 참여 장면의 QR 크기·배치는 바꾸지 않는다.

## 스태프 목록과 로그인 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/staff/StaffHub.tsx` and `apps/web/app/login/`, mockups `staff-entry-a3.html` for the hub and `staff-entry-a2.html` for the login). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-staff-entry-composition.test.cjs` guards it.

- The assignment hub (shown only for two or more assignments; one goes straight to its event, none shows the empty state) is the field screen's dark column. A top bar holds the EVENTOUCH wordmark (orange E) and the account menu as a quiet pill; the title is "오늘 처리할 행사 N곳" with N in orange.
- The event that is `LIVE` is one card with the hub's only orange: a "지금 진행 중" chip, the name, the start to end time at 38px, "내 배정 · 데스크 N곳", and "업무 열기". The rest are flat rows that open as a whole (initial tile, name, start label, kind and count, a status dot, a chevron). Names of desks and booths are not listed; they are the work screen's title. A start label is day-level: "09:00 시작", "내일 10:00 시작", "12.20 09:30 시작". With no live event the title is followed by "지금 진행 중인 행사는 없어요."
- Empty and failed states are an icon tile, the unchanged sentence ("배정된 업무가 없습니다. 운영자에게 문의하세요."), and one outlined "다시 불러오기". Organization line, the changed-organization notice (the rows and card stand down) and the single-assignment shortcut are unchanged.
- The login keeps its markup and copy: a dark band with the wordmark (orange E, from `::first-letter`) and the promise line over a white sheet with 56px fields; the error line and the submit sit at the bottom of the sheet, the error directly above the submit. On wide screens the band and sheet are one framed card. The submit is docked at the bottom of the sheet, not fixed to the screen. Everything after sign-in (staff to 내 업무, operators to the console), the session notice, first-operator setup and the reset help are unchanged.
- Reopened 2026-11-20 (디자인 시스템 적용; `tests/web-staff-entry-composition.test.cjs` asserts it): the live card's chip and each row's state are the shared `StatusPill` ("지금 진행 중", "진행 중", "준비 중") instead of a colour-only dot, the failed and empty tiles carry an icon in the state's tone (warn for waiting on an assignment, danger for a failed load), and loading is a quiet ring with its words, not a white card. Sizes, weights and corners are tokens.
- Reopened 2026-11-20 (주 버튼 색 통일): 로그인의 제출은 진한 주황+흰 글자였고 비밀번호 재설정·계정·초대의 제출은 `auth-entry.module.css`가 `--brand`+`--on-brand`로 다시 칠하고 있었다. 이제 모두 ProductButton의 주 버튼 색 하나(`--action-primary` 진한 주황+흰 글자, 눌림 `--action-primary-pressed`)이고 그 파일은 주 제출의 크기·모서리만 정하고 색은 칠하지 않는다(보조 제출의 흰 바탕+헤어라인만 유지). 어두운 면(스태프 열·랜딩 히어로)의 주 버튼만 `--action-primary-on-dark`다.
- Reopened 2026-11-24 (owner: 스태프 진입 시 현장 문구; `apps/web/app/login/login-copy.ts`, `tests/web-staff-entry-composition.test.cjs` asserts it): when the login address's `next` is a staff area (`/staff` or below, judged with the existing `safeNextPath`), the words turn to field language: the band's small line is "스태프 로그인" over "오늘 배정받은 입장 업무를 열어요.", the sheet title is "스태프 로그인" and the line under it is "운영자에게 받은 이메일과 비밀번호로 로그인하면 내 업무가 열립니다." Every other entry (no `next`, console, event) keeps "운영 로그인" / "모집부터 결과까지, 행사 운영을 한곳에서." / "로그인" / "로그인하면 요청하신 화면으로 돌아갑니다." exactly. The password-reset line stays "비밀번호를 잊으셨나요? 재설정 요청" because the email recovery flow is account-wide with no role condition (staff reach `/account/email` from their own menu). Layout, inputs, the session-expired notice and where sign-in leads are unchanged.

## 계정·첫 화면 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/auth-entry.module.css`, `apps/web/app/landing.module.css`, mockup `account-landing-options.html`; the landing hero is option B "어두운 히어로"). Change it only on a new owner decision; a redesign pass on another screen is not one. `tests/web-account-landing-composition.test.cjs` guards it.

- 비밀번호 재설정, 내 계정 이메일 인증 and 팀 초대 수락 share one frame (`styles.entry`): the login's dark brand band (orange E wordmark from `::first-letter`, the screen's name, the promise line) over a white sheet with 56px fields. On wide screens the band and sheet are one framed card. Forms fill the sheet; an error that leads into a submit sits directly above it with the submit at the bottom, while a lone notice (an unavailable mailer, say) stays in the flow. Inputs, verification and recovery flows, single-use tokens, step copy and focus order are unchanged.
- The landing's header and hero share one full-width ink band (`box-shadow` plus `clip-path` bleed); the product window stays white. The header holds only the brand, a soft-fill 로그인 link (dark ink on `--surface-muted`, option A-3 in `design-review/landing-nav-options.html`), and the 도입 문의 primary button; the four section anchors and their scroll-spy (`NAV_SECTIONS`, `useActiveSection` wiring) are removed. On phones the header inquiry button stays hidden and the fixed bottom inquiry button takes over, as before. The fact strip, tabs, calls to action and the inquiry rules (email only, example figures disclosed) are unchanged. Print keeps its plain frame. The hero's glow bleeds past the container only from 1025px up, where it cannot cause a sideways scroll.
- Below the hero (owner request 2026-11-19: a more persuasive, interactive, less cluttered landing on the same dark identity) the page is a sequence of full-width bands, each with an eyebrow, one headline and one thing to touch (`landing-sections.module.css`): the event in three moments (an auto-advancing tablist that pauses on hover or choice and never moves under reduced motion, over a dark stage of the real product previews); the attendee page you can try (three layouts and five event colors on a drawn phone, labelled a sample); the paper-and-spreadsheet comparison as a switch that turns itself over once when seen; who it fits, with the one "맞지 않는 경우" kept honest; the result with counted-up demo figures; three steps; the three answers; and a closing ink band that mirrors the hero. No totals that were not measured are shown as a track record. Blocks below the fold fade in once (script-armed, so nothing is hidden without script, in print or under reduced motion). On a phone the header scrolls away instead of staying sticky, because the fixed inquiry button already stays at the bottom.
- Reopened 2026-11-20 (디자인 시스템 적용): the entry frames in `auth-entry.module.css` and `login/login-entry.module.css` use the type, weight (400/600/800) and control-radius tokens; the sheet's 28px top curve, the band geometry and every selector the account audits use are unchanged. The undefined `--brand-soft` hover tint became `--surface-accent-soft`.
- Reopened 2026-11-20 (랜딩이 새 제품을 따름; `tests/web-landing-polish.test.cjs`): the drawn product screens follow what ships now. `ProductPreview` draws the console as C1 with the real menu names (운영 / 행사 준비 / 당일 / 결과; no 현장 운영 or 참여 콘텐츠), 운영 현황 as one big entry number with the count list beside it and 최근 입퇴장 under it, 결과 보고서 with the PPTX and print exports, the attendee phones as A1 (white ground, soft cards, event color as accent, a bottom button on the ticket) and the staff phone as the dark scan screen with the three tool tiles. The drawings size themselves by their own width (container queries). The hero shows every tab in one fixed stage (`.heroStage`, `--hero-stage-h`) so the copy beside it and the sections below never move when the tab changes, and the tabs are one tab stop with the arrow keys; picking a tab stops the turning for good. The journey keeps one stage height (`--flow-stage-h`), and on one-column layouts its tabs shrink to a row with the chosen moment as a caption. The attendee-page sample adds the A1 / A2 ground switch and picks the ink on each event color by contrast. The landing's CSS uses only the 400 / 600 / 800 weights, `--r-*` and `--radius-*` corners and token type sizes, with no hex colors; the test holds those rules for the three landing files (the landing stays outside the console token ratchet on purpose). Copy states only shipped features and no measured-sounding figures.

## 새 행사 만들기 확정 구성

The owner approved this composition on 2026-11-16 (`apps/web/app/console/CreateEventDialog.tsx`, `console-home.module.css`, mockup `create-event-a3.html`, "A3"; the time bar of the mock was dropped on purpose). Change it only on a new owner decision.

- 이름, 날짜, 시간, 고객사 are all visible on open; 추가 설정 holds only exact start/end, 정원 and 주소 코드. 진행 형태 is no longer offered or sent (the settings screen already removed it; stored values stay).
- Each field gets the control that fits it instead of one white box: the name is a title input without a box with the 참가자 주소 line under it ("바꾸기" opens 주소 코드), the date is a large soft field with 내일/1주 뒤/1개월 뒤 chips and a plain "선택한 날짜 … · N일 뒤" line, the time is 종일/오전/오후/저녁 chips with a "09:00–18:00 · 9시간" line, 정원 has 50/100/300/500 chips, and the create mode is a two-way segmented bar.
- Chips are native radios that only set values the form already holds (date, start/end, capacity); the payload and the write path (receipts, retry, duplicate, customer registration) are unchanged. Selected chips are ink, so the one orange action stays "행사 만들기".
- Guidance never blocks the write: a same-name event, a past date, a duplicate that keeps the source date, and an end that is not after the start (the server's own rule) show as a one-line notice. With no customers the select is replaced by a one-line explanation and the register action.

Reopened 2026-11-20 (owner chose proposal C1 in `design-review/create-event-improve.html`): on wide screens (900px and up) the form sits beside a read-only "만들어질 행사" summary (name, date and time, 정원, 고객사, 시작 상태 기획), and the footer says what saving creates. Phones keep the single column with no summary. A3's controls, rules and write path are unchanged. `tests/web-create-event-composition.test.cjs` and `tests/web-event-switcher-composition.test.cjs` guard the layout.

## 현장 전환 "다른 행사" (2026-11-20)

Reopened 2026-11-20 (owner chose proposal A in `design-review/event-switcher-options.html`): the event name row of event pages has a "다른 행사" control (`apps/web/app/console/console-ui/EventSwitcher.tsx`). It loads the directory only when opened, lists events with stage and date, marks the current one, and links to the same menu page of the chosen event. Phones show it as a bottom sheet. The overview body and its locked composition are not changed.

Reopened 2026-11-21 (owner: 행사를 메뉴에서 바꾸게, 모바일 시안 보드 9): the "다른 행사" button left the event name row, so event pages show only the plain `행사 / {행사명}` path. 행사 바꾸기 is the current-event card itself: the desktop rail card (⌄) opens a panel beside the rail, the phone drawer's 현재 행사 card unfolds the same list inline (`EventSwitcher variant="rail" | "drawer"`). The panel groups events as 진행 중 / 준비 중 / 종료, shows each as a card with its stage pill (the current one tinted and outlined), shows a search field only above six events, links to the same menu page of the chosen event, and ends with 전체 행사 목록. The rail panel is portaled to the page body so the rail cannot clip it. 새 행사 stays on the event list. The card's contents and the waiting counts are in 콘솔 사이드 레일 below.

## 콘솔 사이드 레일 확정 구성 (2026-12-01)

Reopened 2026-12-01 (owner: 시안 C1 선택, 콘솔 레일; `design-review/console-rail-card-20261201.html`의 C1, 접기 버튼 위치 ① 경계 손잡이, 행사 바꾸기 목록, 폰 메뉴 C1). 이전의 레일 행 간격, "손봐야 할 행사" 선별 목록, 로고 줄의 접기 버튼은 이 항목이 대체한다. Change it only on a new owner decision. `tests/web-console-rail-c1.test.cjs`, `tests/web-console-rail-collapse.test.cjs`, `scripts/web-event-switcher-audit.cjs` guard it.

- 순서: 로고 줄 → 행사 → 행사 카드 → 메뉴 → 고객사 | 팀·권한(아래 고정) → 계정. 행사 카드와 메뉴만 스크롤한다. (Superseded 2026-12-01: 이전 문장은 "운영·행사 준비·당일·결과" 네 그룹 메뉴를 말했다. 아래 "메뉴 8개" 항목이 대체한다.)
- 폭 240px(접으면 64px). 로고 25px(800, 자간 -0.04em)는 메뉴 아이콘과 같은 x(24px)에서 시작한다. 로고 줄은 창 높이 900 이상 56px, 그보다 낮으면 50px.
- 메뉴 행은 아이콘 + 이름이고, 선택 행은 옅은 채움과 주황 아이콘이다(왼쪽 막대 없음). 정밀 포인터(`pointer: fine`)에서 행 높이는 창 높이 900 이상 41px, 790~899 37px, 790 미만 32px, 터치(`pointer: coarse`)는 44px. 행사 설정은 메뉴 스크롤 밖 하단 한 줄에서 고객사·팀·권한과 같은 폭의 세 칸(아이콘 위, 이름 아래)으로 고정하고(검색어를 넣는 동안만 결과 목록에 들어간다), 접은 레일에서는 세로로 쌓는다. 행사 카드는 두 줄(이름 / 단계 점·단계·날짜·장소)이다. 카드·메뉴 영역만 스크롤하며 페이드 단서와 현재 항목 노출을 유지한다. 2026-12-01 실측(모든 기능을 켠 소유자 행사 화면): 1440x900과 1440x800은 내부 스크롤 0, 1366x700은 35px 스크롤(owner: 시안 A 선택).
- 행사 카드(반경 14px, `--r-event-card`): 단계(점 + 이름), 행사명, 날짜·장소, 펼침 화살표. 누르면 행사 바꾸기. 다른 행사의 승인 대기 합계가 1 이상이면 숫자 배지("다른 행사 승인 대기 N건"). 행사 바꾸기 목록의 행사 카드는 승인 대기가 있으면 "승인 대기 N"을 보인다. 종료·보관 행사는 두 곳 모두에서 빼고, 두 배지는 메뉴 배지와 같은 표시 조건(조직 소유자·구성원)을 따른다.
- 메뉴 찾기: 로고 줄 오른쪽 돋보기(행사 화면의 펼친 레일)가 카드 아래에 입력칸을 연다. Escape는 검색어를 지우고 닫으며 돋보기로 돌아간다.
- 접기: 레일 오른쪽 경계에 걸친 28px 원 손잡이(눌리는 영역 44px)가 로고 줄 세로 중앙에 있고, 접어도 같은 자리에서 화살표만 반대다. 모달이 열린 동안은 숨는다. 접은 레일은 아이콘만, 로고는 주황 E, 고객사·팀·권한은 세로, 돋보기는 없다.
- 고객사 | 팀·권한은 좌우 두 칸이다. 권한이 하나면 한 칸이 전체 폭, 둘 다 없으면 줄이 없다. 행사 밖 화면도 같은 자리다.
- 폰 서랍: 행사 → 현재 행사 카드 → 메뉴 찾기(항상 보이는 입력칸) → 아이콘 + 이름 메뉴(46px) → 아래 고정 고객사 | 팀·권한. "메뉴 더 보기" 단서는 가운데 스크롤 영역 안에만 뜬다.

Reopened 2026-12-01 (owner: MVP 운영 단순화, 메뉴 8개): the event menu is one flat list with no group labels (the four group labels are superseded) of eight items: 개요 · 참가자 · 메시지 · 행사 페이지 · 참여 프로그램 · 현장 관리 · 결과 보고서, with 행사 설정 pinned below the list (`console-navigation.ts` `EVENT_RAIL_PAGE_IDS` + `EVENT_PINNED_PAGE_IDS`). The rail structure above (icon menu, fixed foot with 행사 설정 · 고객사 · 팀·권한, edge handle, 240/64px, row heights, 1440x800 and 1440x900 internal scroll 0) is unchanged; only the list got shorter (the four group label rows are gone, so the menu has more room). Names: 운영 현황 → 개요, 참가자 명단 → 참가자, 출입 관리 → 현장 관리, 참여 이벤트 → 참여 프로그램, 행사 안내 and 참가자 화면 → 행사 페이지; the menu name, the page title (h1) and the links that name the destination are one word. A screen that lives under an item has no row and lights its parent (`railPageFor`): 참가자 화면 디자인 → 행사 페이지, 추첨·투표 → 참여 프로그램, 경품 지급 → 현장 관리, 현장 사진 and 기간 분석 → 결과 보고서, 명단 가져오기 → 참가자. 현장 모드 (`/live`) is on no menu and in no search result; its route and code stay parked. Menu search still leads to the hidden screens (명단 가져오기, 추첨·투표, 경품 지급, 현장 사진, 기간 분석) as shortcut rows under the item that holds them, with each screen's own visibility (경품 off, no photo permission). Items with more than one screen draw the same two- or three-segment switch (`console-ui/ConsoleViewSwitch.tsx`) in the same place under the page header: 행사 페이지 「안내 내용 | 화면 디자인」, 결과 보고서 「보고서 | 현장 사진 | 기간 분석」, 현장 관리 「입퇴장·데스크 | 경품」. The segments are plain same-tab links (current one `aria-current="page"`, ink fill like CountTabs; a segment for an unusable screen is not drawn and a switch with one segment draws nothing), so the draft guard and keyboard work as for any link. `tests/web-console-menu-eight.test.cjs`, `tests/web-console-rail-c1.test.cjs` and `tests/web-console-rail-collapse.test.cjs` guard it.

## 디자인 시스템 기초 (2026-11-20)

콘솔 방향은 "하이브리드 C1": 흰 작업면, 헤어라인, 굵기 3종, 반경 3종, 숫자는 숫자가 일인 곳에만 크게, 주황은 그 화면의 하나뿐인 주 행동에만 쓴다. 설정·보고서처럼 구역이 여러 개인 화면만 C2식 흰 카드 묶음을 빌린다. 이 단계는 추가만 하며 기존 화면의 모습은 바꾸지 않는다.

**새 화면·수정은 이 부품과 토큰만 쓴다.** 기존 이름(`--small`, `--radius-*`, `.status-chip` 등)은 아직 옮기지 않은 화면을 위해 남아 있다.

- 토큰(`apps/web/app/tokens.css`, 주석에 "어디에 무엇" 표가 있다)
  - 굵기: `--fw-regular` 400, `--fw-strong` 600, `--fw-heavy` 800
  - 글자 크기: `--text-xs` 12, `--text-sm` 14, `--text-md` 15, `--text-lg` 18, `--text-xl` 22, `--text-2xl` 28, `--text-num` 34(큰 숫자 전용)
  - 줄간격·자간: `--lh-tight` 1.2, `--lh-body` 1.55, `--ls-heading` -.03em, `--ls-num` -.04em
  - 반경: `--r-ctl` 10(버튼·입력), `--r-card` 16(카드·패널), `--r-pill` 999
  - 바탕: `--surface-work`(흰 작업면), `--surface-sunken`(조용한 우물), `--surface-accent-soft`(유일한 주황 면)
  - 상태 면: 기존 `--success|warning|info|danger` 와 `-soft` 쌍. 주황 글자는 `--brand-text`, `--brand` 위 흰 글자는 쓰지 않는다.
- 부품(`apps/web/app/console/console-ui/`)
  - `ConsoleEmptyState`(empty·filtered·error-soft), `StatCard`/`StatRow`, `StatusPill`(ok·wait·info·danger·neutral·live·ink), `ConsoleAvatar`, `ListRow`(행 전체가 하나의 링크·버튼), `CountTabs`(탭), `ConsoleSection`(`heading="rule"`로 제목 아래 헤어라인)
- 재발 방지: `tests/web-design-tokens-guard.test.cjs`가 콘솔·행사 CSS의 px 글자 크기·숫자 반경·hex를 센다. 파일별 개수는 `tests/fixtures/design-token-baseline.json` 이하로만 허용하고, 새 파일과 위 새 부품 CSS는 0이어야 한다. 화면을 토큰으로 옮겨 숫자가 줄면 `node tests/web-design-tokens-guard.test.cjs --update`로 기준선을 낮춘다.
- 부품 계약: `tests/web-console-ds-components.test.cjs`.
- Reopened 2026-11-20 (공용 부품 보강): 화면마다 지역 우회로 만들던 기능을 부품의 **선택 prop**으로 올렸다. 기본 출력은 그대로이고, 지역 `LivePill`·탭·로고 타일·`.saveBar`는 없어졌다.
  - 토큰(추가만): `--text-stage` 48px(StatCard 히어로의 큰 숫자), 어두운 면 투명도 스케일 `--on-dark-8|12|16|24`(채움)와 `--on-dark-72|88`(글자), 어두운 면 위 상태색 `--on-dark-ok|wait|danger`, 주 행동 색 `--action-primary`·`-ink`·`-pressed`(+`-on-dark`·`-on-dark-ink`).
  - `StatusPill`: `id`·`title`·`role`·`aria-*`·`data-*`를 `<span>`으로 전달(`data-status-pill`·`data-size`는 부품 몫), 어두운 면 톤 `on-dark`(조용한 윤곽)·`on-dark-ok`·`on-dark-wait`·`on-dark-danger`(현장 모드의 무대), 목록 칸 정렬 `align="start|center|end"`.
  - `ListRow`: `id`·`data-*`·`aria-*`는 행 요소로, `titleProps`(id·tabIndex)와 `titleAs="h3|h4"`는 제목 요소로(버튼 행은 `<button>` 안에 제목을 둘 수 없어 span 유지). 상호작용은 네 가지 중 하나: ① `href`/`onClick`(본체가 링크·버튼) ② **`cover` + `<ListRowOpen>`**(제목의 한 버튼이 `::after`로 행 전체를 덮고, `center`·`trailing`·`action`의 컨트롤은 그 위에 남는다. 신청 항목 편집이 쓴다) ③ `action`(링크·버튼 행 옆의 별도 컨트롤, 스위치 등. 본체 바깥 형제 요소) ④ `as="summary"`(`<details>`의 요약 줄, 열리면 화살표가 돈다). 그 밖에 `center`(글과 trailing 사이의 막대·미터), `trailingWidth="free"`(trailing 50% 폭 제한 해제), `variant="timeline"`+`time`+`railTone`(시간 열과 레일 점).
  - `ConsoleEmptyState`: `tone="amber"`(사람을 기다리는 빈칸), `size="sm"`(카드·촘촘한 목록 안). `titleAs` 기본은 `p`이고, 제목이 개요에 들어가야 하면 섹션 h2 아래에서 `h3`.
  - `CountTabs`: `mode="tablist"`(`role="tablist"`/`tab`, `aria-selected`, 로빙 tabindex, ←→(순환)·Home·End, `idPrefix`·`controls`로 탭 id와 `aria-controls`, `count` 없는 탭은 배지 없음), `fit="wrap|fill"`(768px 이하에서 줄바꿈 또는 균등 분할, 기본은 상자 안 스크롤), `toggle`(선택한 탭과 **함께** 좁히는 `aria-pressed` 알약 하나, 행사 목록의 "승인 대기만"이 쓸 수 있다. 필터 모드 전용).
  - `StatCard`: `size="hero"`(`--text-stage`, 화면에 하나). `ConsoleAvatar`: `src`(로고 이미지, 흰 헤어라인 타일·`contain`). `ConsoleFormActions`: `sticky`(긴 폼 아래에 붙는 저장 줄, 위쪽 헤어라인·흰 면).
  - 쓰지 않은 것: `ConsoleSectionNav`의 세로 목차 모드는 만들지 않았다(설정의 `SettingsToc`가 지역 구현으로 남음). 행사 목록의 승인 대기 토글과 참여 이벤트·고객사·팀 행은 배치가 확정안과 테스트에 묶여 있어 부품 API만 준비하고 화면은 옮기지 않았다.

Console page frame (2026-12-01, owner: 화면을 전체적으로 안 쓴다 / 불필요한 머리): (1) The content cap is 1680px (was 1360px) and a wider window centers the page instead of leaving a one-sided gap. (2) A page that is a rail item and keeps its registry title is "rail-named": on wide screens its title row and event-date line are hidden (the h1 stays for assistive tech), leaving only state badges and actions as one slim row; a header with neither disappears. (Superseded by "Reopened 2026-12-01 (owner: 공통 부분 일관성)" below: only the entered screens keep a visible title, and phones show the event name only, not the full meta line.)

Reopened 2026-12-01 (owner: 공통 부분 일관성; checklist `docs/design-decisions.md` C1–C11): the console header is one rule for every screen, drawn by `ConsolePage`. **Wide screens (769px and up):** every screen that the rail or a view switch already names (all but the three "entered" screens below) draws no visible title (the h1 stays for assistive tech) and no event-date line; the header is one top row, 44px high, starting at the same y on every screen, with no rule under it. (Exception, 2026-12-02 H11: the 현장 관리 switch keeps 44px segments on wide screens too, so that screen's top row is taller than 44px.) Left: the bundle's view switch (always at the page's left edge) then the state chip (참가자 화면 hub chip, overview stage/intake/D-day); right: refresh icon (`ConsoleRefreshButton`, always first), the secondary button, the primary button. A header with nothing for the row disappears. The view switch is `titleSwitch`, the one slot of the bundle (행사 페이지 안내 내용 | 화면 디자인; 현장 관리 입퇴장·데스크 | 경품; 결과 보고서 행사 마감 | 보고서 | 현장 사진 | 기간 분석, whose first two segments are the in-page hash tabs), also while the screen loads or fails, so the tabs never move; the switch comes before the chip, so a chip that appears late never moves it. The date line is not drawn anywhere; 화면 디자인's "최근 게시 …" moved into the publish chip's popover as one line. 기간 분석 draws no "조회 HH:MM" text (the refresh button's tooltip says it); the overview keeps "자동 확인 HH:MM" because it states that the screen refreshes itself. **Entered screens** (명단 가져오기, 추첨·투표, 신청 항목; no menu item or tab of their own) keep the title, with one back link ("‹ 참가자", "‹ 참여 프로그램", "‹ 행사 설정": `back`) as a plain ghost text link left of the title on the same line (phones: above the title, 44px target), no date line and the rule under the title; the header-right back buttons ("참가 접수로", "참여 프로그램 관리 →") are gone, handoff return links (a task another screen handed over) stay. 현장 모드 keeps its title. **Phones (768px and below):** the header is the title (plus chip) on one line (a 44px row with or without buttons, so a bundle's switch has the same y on every screen), then the plain event name only (organization screens: title only), then the view switch, then the buttons; the title never wraps, and buttons that would crowd it (two or more, or the 참여 프로그램 group) drop to their own row under the switch, while a single small button stays beside the title. The 현장 관리 receiving screen is the exception: it starts with the switch and no title. The date line and "최근 게시 …" lines in the screen paragraphs below (and 참가 접수로 / 참여 프로그램 관리 → on 신청 항목 and 추첨·투표) are superseded by this paragraph.

## 참가자 디자인 시스템 기초 (2026-11-20)

참가자(공개·폰) 화면의 공통 기초다. 기존 화면의 모양은 바꾸지 않고 새 화면이 얹을 부품만 추가한다(`apps/web/app/event/[slug]/ui/`).

- **팔레트 파생(한 곳):** `apps/web/lib/event-palette.ts`의 `deriveEventPalette(color)`가 행사 색에서 `accent`(채움), `accentStrong`(눌림), `accentSoft`(흰 바탕 위 약 11% 틴트), `onAccent`(포인트 위 글자), `accentInk`(포인트를 글자로 쓸 때)를 만든다. `onAccent`는 포인트·눌림색 위에서, `accentInk`는 흰 바탕·연한 면·연한 카드 위에서 모두 WCAG AA 4.5:1 이상이다(색상 명도를 낮춰 맞춘다). 비었거나 잘못된 색은 제품 브랜드 `#EA552E` 팔레트가 된다. `paletteStyle(color)`가 `--ev-accent`·`--ev-accent-strong`·`--ev-accent-soft`·`--ev-on-accent`·`--ev-accent-ink`를 낸다.
- **글자색 계산 한 가지:** `readableInk`(`lib/attendee-home.ts`)와 `homeSurfaceStyle`의 글자색은 같은 알고리즘이다(어두운 잉크·흰색 중 대비가 큰 쪽, 4.55:1에 못 미치면 순흑·순백으로 올림).
- **두 모드, 한 래퍼:** `AttendeeSurface`가 팔레트와 바탕을 적용하고 `data-attendee-mode`를 단다. `a1`(기본)은 흰 바탕에 행사 색을 단추·칩·아이콘·진행에만 쓰는 토스형이다. `a2`(선택)는 행사 색이 바탕이고 흰 카드가 그 위에 놓인다(바탕 색은 행사의 기존 배경색 기능을 그대로 쓴다: `ground`). 컴포넌트는 모드를 직접 정하지 않고 래퍼의 값에 따라 모양만 바뀐다.
- **부품:** `AttendeeCard`(22px 카드, soft·white), `AttendeeSectionHeader`(작은 라벨+큰 제목+링크), `AttendeeListRow`·`AttendeeList`(아이콘 타일+제목·메타+화살표, 한 줄이 56px 이상의 한 대상), `AttendeeStateMessage`(empty·error·info; 오류는 `role="alert"`, 나머지는 `role="status"`), `BottomAction`·`BottomActionSpacer`(하단 고정 주 버튼+보조, 안전 영역, 520px 열), `AttendeeStep`(1/3 진행), `AttendeeIcon`(아이콘 한 곳: `AttendeeIcons`).
- **규칙:** 부품 CSS는 `tokens.css`와 `--ev-*`만 쓴다(hex·px 글자 크기·px 반경 금지), 굵기는 400·600·800, 조작 대상은 48px 이상, 줄바꿈은 `keep-all`, 움직임은 `prefers-reduced-motion: no-preference` 안에서만. 계약은 `tests/web-attendee-ds-components.test.cjs`와 `tests/event-palette.test.cjs`가 지킨다.
- **Reopened 2026-11-20 (참가자 쪽 정리):** 화면마다 복사돼 있던 것은 한 곳으로 모았다: 탭 티켓 보관 `lib/attendee-ticket-storage.ts`(세션 스토리지 키 `eventouch.ticket.<slug>`, 막히면 읽기 빈값·쓰기 false), 요청 id `lib/command-id.ts`(`randomUUID`가 없는 http 환경에서도 128비트 난수), JSON 가드 `lib/json-guards.ts`, 게시된 모습 읽기 `readAttendeeTheme`(안내·홈·신청·티켓·참여하기 모두), 배너 채움·그림·글자 톤 `lib/banner-appearance.ts`+`useBannerAppearance`(`HomeHero`와 `EventBanner`가 공유; 두 컴포넌트는 마크업이 달라 합치지 않았다). 입력란 아래 한 줄 오류는 `AttendeeFieldError`(role=alert, 위험색 작은 글씨)이고 `AttendeeStateMessage`는 화면이 보여 줄 수 없는 것에만 쓴다. 행사 색이 어두울 때 고정 공지 아이콘 글리프가 배경과 같아지던 결함은 글리프를 말풍선의 `--ev-on-accent`로 고쳤다.

## Loading and motion (2026-11-23)

- **Loading is a shape, not a sentence.** A console screen that loads data draws a skeleton shaped like the screen (`ConsoleStatePanel kind="loading" shape=…`; shapes: overview, list, form, cards, split). The page header stays real. The skeleton fades in after 120ms so a fast response never flashes it; after 4s the plain sentence appears for everyone; the message is always announced through a visually hidden `role="status"`. Route-level `loading.tsx` fills the page area under the persistent shell the moment a link is clicked.
- **Things that arrive ease in** (`--enter`, `--ease-out`): dialogs, drawers, menus, popovers. Nothing animates on the way out, so nothing blocks the next action. Buttons settle 1px on press; colour stays instant. Reduced motion turns every animation off; skeleton blocks stay as flat shapes.
- **Attendee screens stay current without being disturbed.** The participation screen re-reads every 15s and when the tab returns, only while nothing is typed, in flight or in conflict; a failed background read never replaces a readable screen. Home quiet tabs refresh every 20s (vote/roulette/stamp keep 4.5s).
