/**
 * Console page registry: metadata ONLY.
 *
 * This module maps every console screen to its route and holds the one definition of the event menu (EVENT_MENU_GROUPS).
 * It is not a permission authority: the server reads and the command authorization stay authoritative. The rail, the
 * phone menu, the tab rows, the unit tests and the browser audits all read their names, order and routes from here, so no
 * one of them spells a menu label.
 *
 * Pure module: no React, no hooks, no data fetching.
 */

export type ConsolePageId =
  | "events"
  | "clients"
  | "team"
  | "overview"
  | "participants"
  | "participantOnsite"
  | "participantRegistration"
  | "participantImport"
  | "messages"
  | "messageTemplates"
  | "messageScheduled"
  | "messageCompose"
  | "operations"
  | "live"
  | "liveBoard"
  | "programsScene"
  | "programs"
  | "programsDraw"
  | "programsPoll"
  | "programsQuiz"
  | "programsQa"
  | "programsSurvey"
  | "programsPhoto"
  | "programsBoard"
  | "booths"
  | "boothsStaff"
  | "boothsGoal"
  | "boothsMap"
  | "draws"
  | "drawsVote"
  | "drawsRoulette"
  | "drawsLucky"
  | "photos"
  | "content"
  | "contentProgram"
  | "contentVenue"
  | "attendeePage"
  | "form"
  | "rewards"
  | "settings"
  | "reports"
  | "analysis"
  | "screensStatus";

export type ConsolePageScope = "organization" | "event";

export type ConsolePageLayout = "directory" | "workspace";

export type ConsolePageMeta = {
  /** Rail/menu label. */
  label: string;
  /** Menu title used for the page H1. */
  title: string;
  /** The one muted description line under the title. A screen under a menu page shares that page's line (consolePageDescription). */
  description?: string;
  /** Organization pages render without an event context row. */
  scope: ConsolePageScope;
  /**
   * Body shape hint. Only the events home is a directory; every other page
   * is a workspace of sections.
   */
  layout: ConsolePageLayout;
};

export const CONSOLE_PAGES: Record<ConsolePageId, ConsolePageMeta> = {
  events: { label: "행사", title: "행사", description: "관리 중인 행사를 확인하고 운영합니다.", scope: "organization", layout: "directory" },
  clients: { label: "고객사", title: "고객사", description: "행사를 의뢰한 고객사 정보를 관리합니다.", scope: "organization", layout: "workspace" },
  team: { label: "팀·권한", title: "팀·권한", description: "팀원과 행사별 운영 권한을 관리합니다.", scope: "organization", layout: "workspace" },
  overview: { label: "행사 홈", title: "행사 홈", scope: "event", layout: "workspace" },
  form: { label: "양식 설정", title: "양식 설정", description: "답변을 받은 항목은 형식을 바꿀 수 없으니, 먼저 확인하고 참가자를 받으세요.", scope: "event", layout: "workspace" },
  participants: { label: "참가자 명단", title: "참가자 명단", description: "참가자를 확인하고 정보를 고칩니다.", scope: "event", layout: "workspace" },
  participantOnsite: { label: "현장 등록", title: "현장 등록", description: "현장에 온 참가자를 바로 등록합니다.", scope: "event", layout: "workspace" },
  participantRegistration: { label: "참가 접수", title: "참가 접수", scope: "event", layout: "workspace" },
  participantImport: { label: "명단 가져오기", title: "명단 가져오기", scope: "event", layout: "workspace" },
  messageCompose: { label: "보내기", title: "보내기", scope: "event", layout: "workspace" },
  messages: { label: "보낸 내역", title: "보낸 내역", scope: "event", layout: "workspace" },
  messageTemplates: { label: "템플릿 설정", title: "템플릿 설정", scope: "event", layout: "workspace" },
  messageScheduled: { label: "보낸 내역", title: "보낸 내역", scope: "event", layout: "workspace" },
  operations: { label: "입장·퇴장", title: "입장·퇴장", scope: "event", layout: "workspace" },
  liveBoard: { label: "이벤트 진행", title: "이벤트 진행", scope: "event", layout: "workspace" },
  programsPhoto: { label: "사진·게시글", title: "사진·게시글", description: "참가자가 올린 것을 보고, 공개할 것을 고릅니다.", scope: "event", layout: "workspace" },
  programsBoard: { label: "게시글", title: "사진·게시글", scope: "event", layout: "workspace" },
  rewards: { label: "경품 지급", title: "경품 지급", description: "당첨자가 경품을 받아 가면 「수령 처리」를 누릅니다.", scope: "event", layout: "workspace" },
  booths: { label: "부스", title: "부스", description: "참가자가 부스를 돌며 인증을 받습니다. 인증 방식은 부스마다 정합니다.", scope: "event", layout: "workspace" },
  boothsStaff: { label: "부스", title: "부스", scope: "event", layout: "workspace" },
  // Owner 2026-12-25: 완주 경품 and 부스 지도 sat under the booth list where nobody found them; each is its own tab.
  boothsMap: { label: "부스 지도", title: "부스 지도", description: "배치도를 올리고 부스 위치를 찍어 참가자 화면에 보입니다.", scope: "event", layout: "workspace" },
  boothsGoal: { label: "완주 경품", title: "완주 경품", description: "부스를 몇 곳 돌면 어떤 경품을 줄지 정합니다.", scope: "event", layout: "workspace" },
  reports: { label: "보고서", title: "보고서", description: "행사 통계와 현장 기록을 정리해 결과 보고서를 만듭니다.", scope: "event", layout: "workspace" },
  photos: { label: "현장 사진", title: "현장 사진", description: "현장 사진을 모아 두고, 결과 보고서에 쓸 사진을 고릅니다.", scope: "event", layout: "workspace" },
  analysis: { label: "통계", title: "통계", description: "기간을 골라 입장, 신청, 참여 숫자를 봅니다.", scope: "event", layout: "workspace" },
  settings: { label: "행사 설정", title: "행사 설정", description: "여기서 고친 내용이 참가자 휴대폰과 TV에 나옵니다.", scope: "event", layout: "workspace" },
  attendeePage: { label: "화면 꾸미기", title: "화면 꾸미기", description: "참가자가 휴대폰에서 보는 행사 화면을 꾸밉니다.", scope: "event", layout: "workspace" },
  contentProgram: { label: "일정", title: "일정", description: "참가자 화면의 행사 안내에 나오는 일정입니다.", scope: "event", layout: "workspace" },
  contentVenue: { label: "행사장 정보", title: "행사장 정보", description: "참가자 화면에 나오는 행사장 위치와 오시는 길입니다.", scope: "event", layout: "workspace" },
  content: { label: "공지사항", title: "공지사항", scope: "event", layout: "workspace" },
  // 아래는 메뉴에도 다른 화면에도 이어지는 곳이 없는 옛 화면이다. 저장해 둔 주소로만 열리고, 위에 「이벤트 진행」 돌아가기가 있다(LIVE_BOARD_SETTING_PAGE_IDS).
  live: { label: "현장 모드", title: "현장 모드", scope: "event", layout: "workspace" },
  programs: { label: "참여 이벤트", title: "참여 이벤트", description: "만들어 둔 이벤트의 자세한 설정입니다.", scope: "event", layout: "workspace" },
  programsScene: { label: "직접 꾸민 화면", title: "직접 꾸민 화면", description: "TV에 띄울 화면을 직접 꾸밉니다.", scope: "event", layout: "workspace" },
  programsDraw: { label: "럭키드로우", title: "럭키드로우", scope: "event", layout: "workspace" },
  programsPoll: { label: "투표/설문", title: "투표/설문", scope: "event", layout: "workspace" },
  programsQuiz: { label: "퀴즈", title: "퀴즈", scope: "event", layout: "workspace" },
  programsQa: { label: "Q&A", title: "Q&A", scope: "event", layout: "workspace" },
  programsSurvey: { label: "만족도 평가", title: "만족도 평가", scope: "event", layout: "workspace" },
  draws: { label: "경품 추첨", title: "경품 추첨", scope: "event", layout: "workspace" },
  drawsRoulette: { label: "모바일 룰렛", title: "모바일 룰렛", scope: "event", layout: "workspace" },
  drawsLucky: { label: "럭키 번호", title: "럭키 번호", scope: "event", layout: "workspace" },
  drawsVote: { label: "팀 투표", title: "팀 투표", scope: "event", layout: "workspace" },
  screensStatus: { label: "TV 상태", title: "TV 상태", scope: "event", layout: "workspace" },
};

export type EventMenuGroup = {
  id: string;
  label: string;
  /** 이름 아래에 늘 보이는 작은 글자: 안에 무엇이 있는지. */
  hint: string;
  /** 이 메뉴의 탭. 하나뿐이면 탭 막대를 그리지 않는다. */
  items: readonly ConsolePageId[];
};

/**
 * 행사 메뉴 (owner 2026-12-28, 시안 1-메뉴): 행사 전에 할 일 → 행사 날 할 일 → 끝난 뒤 할 일 순서의 큰 주제 여덟 개. 여닫지 않는다: 안에 든 화면은 이름 아래에 늘 보인다.
 * 「대형 화면」과 「참가자 화면」은 메뉴가 아니다. TV는 이벤트·공지사항·입장·퇴장에서 만들거나 고른 자리에서 바로 띄우고, 참가자 화면 꾸미기는 행사 설정에 있다.
 * 메뉴 이름·순서·탭은 여기 한 곳에만 적는다: 왼쪽 메뉴, 휴대폰 메뉴, 탭 막대, 테스트, 화면 점검이 모두 이것을 읽는다.
 */
export const EVENT_MENU_GROUPS: readonly EventMenuGroup[] = [
  { id: "home", label: "행사 홈", hint: "입장 현황, 할 일, 오늘 일정", items: ["overview"] },
  { id: "participants", label: "참가자 등록", hint: "양식 설정, 참가자 명단, 현장 등록", items: ["form", "participants", "participantOnsite"] },
  { id: "messages", label: "문자·알림톡", hint: "보내기, 보낸 내역, 템플릿 설정", items: ["messageCompose", "messages", "messageTemplates"] },
  { id: "entry", label: "입장·퇴장", hint: "QR 찍기, 이름 찾기, 명찰 인쇄", items: ["operations"] },
  { id: "live", label: "이벤트", hint: "이벤트 진행, 사진·게시글, 경품 지급", items: ["liveBoard", "programsPhoto", "rewards"] },
  { id: "booths", label: "부스 설정", hint: "부스, 부스 지도, 완주 경품", items: ["booths", "boothsMap", "boothsGoal"] },
  { id: "report", label: "결과 보고서", hint: "보고서, 현장 사진, 통계", items: ["reports", "photos", "analysis"] },
  { id: "settings", label: "행사 설정", hint: "행사 이름·날짜, 화면 꾸미기, 일정, 행사장 정보, 공지사항", items: ["settings"] },
];

/** 행사 설정에서 들어가는 화면: 메뉴 행이 없고 위에 「행사 설정」 돌아가기가 붙는다. */
export const SETTINGS_SUBPAGE_IDS: readonly ConsolePageId[] = ["attendeePage", "contentProgram", "contentVenue", "content"];

/**
 * 이벤트를 종류별로 다루던 옛 화면(owner 2026-12-28: 만들기부터 내리기까지 이벤트 진행 한 곳에서 이어진다). 메뉴·탭·검색·버튼 어디서도 들어가지 않고,
 * 저장해 둔 주소로 열면 위에 「이벤트 진행」 돌아가기가 붙는다.
 */
export const LIVE_BOARD_SETTING_PAGE_IDS: readonly ConsolePageId[] = [
  "programs", "programsDraw", "programsPoll", "programsQuiz", "programsQa", "programsSurvey", "programsScene", "screensStatus",
  "draws", "drawsRoulette", "drawsLucky", "drawsVote", "live",
];

/** Every menu page in menu order, without its group. */
export const EVENT_RAIL_PAGE_IDS: readonly ConsolePageId[] = EVENT_MENU_GROUPS.flatMap((group) => group.items);

/** The menu page a screen belongs to: itself, or the page it hangs under. Its section lights in the menu and its tab is the current one. */
const RAIL_PARENT: Partial<Record<ConsolePageId, ConsolePageId>> = {
  participantRegistration: "form",
  participantImport: "participants",
  // 예약은 「보낸 내역」의 「예약」에서 본다(2026-12-23): 옛 대기 목록 주소는 그 칸이 눌린 같은 목록이다.
  messageScheduled: "messages",
  programsBoard: "programsPhoto",
  boothsStaff: "booths",
  ...Object.fromEntries(SETTINGS_SUBPAGE_IDS.map((pageId) => [pageId, "settings" as const])),
  ...Object.fromEntries(LIVE_BOARD_SETTING_PAGE_IDS.map((pageId) => [pageId, "liveBoard" as const])),
};
export function railPageFor(pageId: ConsolePageId): ConsolePageId {
  return RAIL_PARENT[pageId] ?? pageId;
}

/** The menu a page belongs to. */
export function sectionOf(pageId: ConsolePageId): EventMenuGroup | undefined {
  const row = railPageFor(pageId);
  return EVENT_MENU_GROUPS.find((group) => group.items.includes(row));
}

/** The screen an entered page goes back to (one link above its title): 공지사항 → 행사 설정, 옛 종류별 화면 → 이벤트 진행. */
export function pageBackOf(pageId: ConsolePageId): ConsolePageId | undefined {
  return SETTINGS_SUBPAGE_IDS.includes(pageId) ? "settings" : LIVE_BOARD_SETTING_PAGE_IDS.includes(pageId) ? "liveBoard" : undefined;
}

/** The program kinds behind the thin `/programs/{kind}` routes: the same work screen filtered to one program module type. */
export const PROGRAM_KINDS = ["draw", "poll", "quiz", "qa", "survey", "photo", "board"] as const;
export type ProgramKind = (typeof PROGRAM_KINDS)[number];
const PROGRAM_KIND_PAGE: Record<ProgramKind, ConsolePageId> = {
  draw: "programsDraw", poll: "programsPoll", quiz: "programsQuiz", qa: "programsQa", survey: "programsSurvey", photo: "programsPhoto", board: "programsBoard",
};
export function programKindPage(kind: ProgramKind): ConsolePageId {
  return PROGRAM_KIND_PAGE[kind];
}
export function programKindOf(pageId: ConsolePageId): ProgramKind | null {
  return PROGRAM_KINDS.find((kind) => PROGRAM_KIND_PAGE[kind] === pageId) ?? null;
}
export function isProgramKind(value: string): value is ProgramKind {
  return (PROGRAM_KINDS as readonly string[]).includes(value);
}

/**
 * 켜고 끄는 스위치가 있는 화면은 부스뿐이다(「부스 사용」). 나머지 기능은 만들거나 띄우면 저절로 켜진다(server/feature-on-demand.js):
 * 콘솔에 기능 목록을 두지 않는다(owner 2026-12-28: 이미 이벤트를 만들었는데 사용할 기능이 왜 필요한가).
 */
export const MENU_USE_FEATURE: Partial<Record<ConsolePageId, string>> = { booths: "stamp" };

/** 메뉴를 가리는 것은 계정 권한 하나다(현장 사진은 증빙 사진을 다룰 수 있는 계정만). 서버가 읽기와 쓰기를 따로 판단한다. */
export type MenuVisibilityContext = { canManageEvidencePhotos: boolean };

export function isMenuPageVisible(pageId: ConsolePageId, context: MenuVisibilityContext): boolean {
  return pageId !== "photos" || context.canManageEvidencePhotos;
}

/** The tabs of a section that are drawn. */
export function visibleSectionPages(group: EventMenuGroup, context: MenuVisibilityContext): ConsolePageId[] {
  return group.items.filter((pageId) => isMenuPageVisible(pageId, context));
}

/** A section is drawn only while at least one of its pages is. */
export function visibleMenuGroups(context: MenuVisibilityContext): EventMenuGroup[] {
  return EVENT_MENU_GROUPS.map((group) => ({ ...group, items: visibleSectionPages(group, context) })).filter((group) => group.items.length > 0);
}

/** Rail/menu label: the page label, so the tabs, the page title and the links all use one name. */
export function railLabel(pageId: ConsolePageId): string {
  return CONSOLE_PAGES[pageId].label;
}

/**
 * Event-switch (rail card / phone drawer) destination: the compose screen
 * never carries its draft to another event, so switching away from it lands
 * on that event's message list instead (W14). Every other screen keeps
 * itself, so an in-progress read stays where it is.
 */
export function eventSwitchPageFor(pageId: ConsolePageId): ConsolePageId {
  return pageId === "messageCompose" ? "messages" : pageId;
}

/** Flattened order for callers that only need a page list. */
export const EVENT_PAGE_IDS: readonly ConsolePageId[] = EVENT_RAIL_PAGE_IDS;

/** The one muted line under a page title. A page that says what it does with its title alone has none. */
export function consolePageDescription(pageId: ConsolePageId): string | undefined {
  return CONSOLE_PAGES[pageBackOf(pageId) ? pageId : railPageFor(pageId)].description;
}

/**
 * Words that find a page besides its name: work words and the names this console used before, so an old habit still finds the new place
 * (라이브 이벤트 → 이벤트 진행, 대형 화면 → 이벤트 진행, 참가자 화면 → 행사 설정).
 */
const EVENT_MENU_TERMS: Partial<Record<ConsolePageId, string>> = {
  // 진행 단계는 2026-12-14부터 행사 홈의 「진행 단계」 카드에서 바꾼다(owner).
  overview: "개요 대시보드 운영 현황 오늘 할 일 입장률 진행 단계 행사 단계 단계 전환",
  form: "참가 신청 신청 항목 신청 양식 항목 편집 필수 항목 등록 질문 필드 동의 문구 정보 수집 동의 양식 게시 참가 접수 접수 열기 접수 닫기 접수 정책 확정 방식 자동 확정 운영자 승인 정원 재입장 연락처 인증 문의처",
  participants: "참가자 리스트 참가자 명단 명단 승인 대기 참석자 검색 명찰 네임택 티켓 등록자 엑셀 CSV 명단 가져오기 업로드",
  participantOnsite: "현장 등록 현장 접수 참가자 추가 신규 등록 바로 등록",
  participantRegistration: "참가 접수 신청 및 접수 접수 정책 접수 열기 접수 닫기 접수 마감 양식 게시 참가 확정 방식 정원 재입장 연락처 인증 문의처",
  participantImport: "명단 가져오기 업로드 엑셀 CSV 등록",
  messageCompose: "메시지 문자 발송 작성 쓰기 보내기 SMS LMS MMS 사진 문자 알림톡 카카오",
  messages: "메시지 문자 발송 SMS LMS MMS 알림톡 예약 예약 발송 대기 예약 취소 발송 관리 발송 기록 발송 내역 보낸 내역 실패",
  messageTemplates: "메시지 템플릿 문구 안내 문자 관리 자동 안내 자동 발송 알림 문구 카카오 검수 승인",
  operations: "참가자 출입 행사 운영 입장·퇴장 현황 접수·입장 접수 입장 출입 관리 체크인 체크아웃 입장 퇴장 데스크 현장 운영 QR 스캔 이름 찾기 명찰 인쇄",
  liveBoard: "라이브 이벤트 라이브 이벤트 현황 라이브 진행 실행 지금 화면 발표 화면 대형 화면 전광판 TV 티비 띄우기 내리기 화면 연결 참여 프로그램 퀴즈 추첨 투표 설문 Q&A 질문 만족도 룰렛 럭키드로우 럭키번호 경품 추첨 팀 투표 순위 장면 직접 꾸민 화면 이벤트 만들기",
  programsPhoto: "사진 참여 사진 승인 포토 이벤트 참가자 사진 게시글 게시판 참여 게시판 행사 게시판 응원 후기 글",
  rewards: "경품 수령 지급 당첨자 수령 처리",
  booths: "부스 스탬프 스탬프 투어 부스 이용 인증 스탭 인증 스태프 인증 방식 부스 QR 운영 시간 수량",
  boothsMap: "부스 지도 배치도 부스 위치 지도 게시",
  boothsGoal: "스탬프 완주 완주 경품 경품 이용권 시작 이용권",
  reports: "사진 보고서 결과 보고서 보고서 PDF 인쇄 마감 행사 마감 리포트",
  photos: "현장 사진 관리 현장 사진 증빙 보관함 사진 ZIP",
  analysis: "기간 분석 통계 기간별 일별 신청 입장",
  settings: "기본 설정 기본 정보 행사 이름 일시 날짜 장소 행사 안내 페이지 참가자 화면 참가자 페이지",
  attendeePage: "페이지 꾸미기 행사 페이지 홈 화면 디자인 홈 모양 키비주얼 배너 색 홈 메뉴 안내 QR 안내판 인쇄 참가자 화면 참가자 페이지",
  contentProgram: "행사 페이지 일정 프로그램 시간표 타임테이블 상세 프로그램 위치 이미지",
  contentVenue: "행사 페이지 장소 오시는 길 지도 행사장 정보 약도 주차",
  content: "행사 페이지 행사 안내 공지·안내 공지 공지사항 알림 스토리",
};

function matchesMenuWords(label: string, query: string): boolean {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const searchable = label.toLowerCase().replace(/[\s·]/g, "");
  return terms.every((term) => searchable.includes(term.replace(/·/g, "")));
}

export function matchesEventMenu(pageId: ConsolePageId, query: string): boolean {
  const page = CONSOLE_PAGES[pageId];
  return matchesMenuWords([page.label, page.title, EVENT_MENU_TERMS[pageId] ?? ""].join(" "), query);
}

/** Screens without a menu row of their own: a menu search for their name or work words leads to them from the page that holds them. */
const MENU_SUBPAGE_SHORTCUTS: ReadonlyArray<{ parent: ConsolePageId; pageId: ConsolePageId }> = [
  { parent: "form", pageId: "participantRegistration" },
  { parent: "participants", pageId: "participantImport" },
  ...SETTINGS_SUBPAGE_IDS.map((pageId) => ({ parent: "settings" as ConsolePageId, pageId })),
];

export type EventMenuShortcut = { label: string; href: string; pageId: ConsolePageId };

/** Search results that stand for a screen under a menu page (명단 가져오기, 참가 접수, 공지사항, 일정 …), without adding menu rows. */
export function eventMenuShortcuts(pageId: ConsolePageId, eventId: string | undefined, query: string): EventMenuShortcut[] {
  if (!query.trim()) return [];
  return MENU_SUBPAGE_SHORTCUTS.filter((item) => item.parent === pageId).flatMap((item) => {
    const href = consolePageHref(item.pageId, eventId);
    const { label } = CONSOLE_PAGES[item.pageId];
    return href && matchesMenuWords(`${label} ${EVENT_MENU_TERMS[item.pageId] ?? ""}`, query) ? [{ label, href, pageId: item.pageId }] : [];
  });
}

/** Organization root destinations. Team lives in the operator menu. */
export const MAIN_PAGE_IDS: readonly ConsolePageId[] = ["events", "clients"];

/**
 * The route of every event page, relative to the event: the one table `consolePageHref` and `resolveConsolePage` both
 * read. The thin routes (v1.2) reuse an existing work screen filtered to one kind or opened on one tab; no route was
 * renamed or removed.
 */
export const EVENT_PAGE_PATHS: Record<Exclude<ConsolePageId, "events" | "clients" | "team">, string> = {
  overview: "",
  participants: "participants",
  participantOnsite: "participants/register",
  participantRegistration: "participants/registration",
  participantImport: "participants/import",
  messages: "messages",
  messageTemplates: "messages/templates",
  messageScheduled: "messages/scheduled",
  messageCompose: "messages/compose",
  operations: "operations",
  live: "live",
  liveBoard: "live-board",
  programsScene: "scenes",
  programs: "programs",
  programsDraw: "programs/draw",
  programsPoll: "programs/poll",
  programsQuiz: "programs/quiz",
  programsQa: "programs/qa",
  programsSurvey: "programs/survey",
  programsPhoto: "programs/photo",
  programsBoard: "programs/board",
  booths: "booths",
  boothsStaff: "booths/staff",
  boothsGoal: "booths/goal",
  boothsMap: "booths/map",
  draws: "draws",
  drawsVote: "draws/vote",
  drawsRoulette: "draws/roulette",
  drawsLucky: "draws/lucky",
  photos: "photos",
  content: "content",
  contentProgram: "content/program",
  contentVenue: "content/venue",
  attendeePage: "page",
  form: "form",
  rewards: "rewards",
  settings: "settings",
  reports: "reports",
  analysis: "analysis",
  screensStatus: "screens-status",
};

/**
 * Returns the existing route for a page. Event-scoped pages need an event
 * id; when it is missing or blank this returns `undefined` so callers render
 * no link instead of a broken one. Organization pages ignore `eventId`.
 */
export function consolePageHref(pageId: ConsolePageId, eventId?: string): string | undefined {
  switch (pageId) {
    case "events":
      return "/console";
    case "clients":
      return "/console/clients";
    case "team":
      return "/console/team";
    default: {
      const id = eventId?.trim();
      if (!id) return undefined;
      const base = `/console/events/${encodeURIComponent(id)}`;
      const rest = EVENT_PAGE_PATHS[pageId];
      return rest ? `${base}/${rest}` : base;
    }
  }
}

export type ConsolePageResolution = {
  pageId: ConsolePageId;
  eventId?: string;
};

const PAGE_BY_EVENT_PATH: ReadonlyMap<string, ConsolePageId> = new Map(
  (Object.entries(EVENT_PAGE_PATHS) as Array<[ConsolePageId, string]>).map(([pageId, path]) => [path, pageId]),
);

/**
 * Resolves a console pathname to its page. Query strings and hashes are
 * ignored. Only exact known routes classify: unknown descendants resolve to
 * `null` so arbitrary subpaths never masquerade as menu pages. The known
 * children are the entries of EVENT_PAGE_PATHS (`participants/import|registration|register`,
 * `messages/compose|templates|scheduled`, `programs/{kind}`, `booths/staff`, `draws/vote|roulette|lucky`, `content/program|venue`) and the
 * old `settings/fields` address. Only the event id segment is decoded, inside a guard; undecodable segments resolve to `null`.
 *
 * No parent is returned: callers needing rail state derive the active
 * row themselves (participantImport → participants).
 */
export function resolveConsolePage(pathname: string): ConsolePageResolution | null {
  const path = pathname.split(/[?#]/, 1)[0] ?? "";
  const normalized = path.length > 1 ? path.replace(/\/+$/, "") : path;
  if (normalized === "/console") return { pageId: "events" };
  if (normalized === "/console/clients") return { pageId: "clients" };
  if (normalized === "/console/team") return { pageId: "team" };

  const eventMatch = /^\/console\/events\/([^/]+)(?:\/(.*))?$/.exec(normalized);
  if (!eventMatch) return null;
  let eventId: string;
  try {
    eventId = decodeURIComponent(eventMatch[1]);
  } catch {
    return null;
  }
  if (!eventId) return null;

  const rest = eventMatch[2] ?? "";
  // The old 신청 항목 address only redirects (query and hash kept) to the 참가자 양식 설정 screen; it resolves there meanwhile.
  if (rest === "settings/fields") return { pageId: "form", eventId };
  const pageId = PAGE_BY_EVENT_PATH.get(rest);
  return pageId ? { pageId, eventId } : null;
}
