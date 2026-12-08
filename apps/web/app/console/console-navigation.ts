/**
 * Console page registry: metadata ONLY.
 *
 * This module maps every console menu destination to the route that already
 * exists today. It is not a permission authority: the rail, the server reads
 * and the command authorization stay authoritative. It creates no routes and
 * no features; parallel page migrations use it so headers, links and titles
 * resolve from one place.
 *
 * Pure module: no React, no hooks, no data fetching.
 */

export type ConsolePageId =
  | "events"
  | "clients"
  | "team"
  | "overview"
  | "participants"
  | "participantRegistration"
  | "participantImport"
  | "messages"
  | "messageCompose"
  | "operations"
  | "live"
  | "programs"
  | "booths"
  | "draws"
  | "photos"
  | "content"
  | "attendeePage"
  | "form"
  | "rewards"
  | "settings"
  | "reports"
  | "analysis";

export type ConsolePageScope = "organization" | "event";

export type ConsolePageLayout = "directory" | "workspace";

export type ConsolePageMeta = {
  /** Rail/menu label. */
  label: string;
  /** Menu title used for the page H1. */
  title: string;
  /**
   * The one muted description line under the title, written once per menu parent (V3.3, 2026-12-02): the
   * screens that live under a parent share it (railPageFor), see consolePageDescription.
   */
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
  overview: { label: "개요", title: "개요", scope: "event", layout: "workspace" },
  participants: { label: "참가자", title: "참가자", description: "신청 접수부터 티켓과 참가자 명단까지 관리합니다.", scope: "event", layout: "workspace" },
  participantRegistration: { label: "참가 접수", title: "참가 접수", scope: "event", layout: "workspace" },
  participantImport: { label: "명단 가져오기", title: "명단 가져오기", scope: "event", layout: "workspace" },
  messages: { label: "메시지", title: "메시지", description: "문자·알림톡을 작성하고 발송 및 예약 내역을 확인합니다.", scope: "event", layout: "workspace" },
  messageCompose: { label: "메시지", title: "메시지 작성", scope: "event", layout: "workspace" },
  operations: { label: "행사 운영", title: "행사 운영", scope: "event", layout: "workspace" },
  live: { label: "현장 모드", title: "현장 모드", scope: "event", layout: "workspace" },
  programs: { label: "프로그램", title: "프로그램", description: "투표, 퀴즈, 추첨 등 참여 프로그램을 만들고 운영합니다.", scope: "event", layout: "workspace" },
  booths: { label: "부스", title: "부스", scope: "event", layout: "workspace" },
  draws: { label: "추첨·투표", title: "추첨·투표", scope: "event", layout: "workspace" },
  photos: { label: "현장 사진", title: "현장 사진", scope: "event", layout: "workspace" },
  content: { label: "행사 페이지", title: "행사 페이지", description: "참가자가 휴대폰에서 보는 행사 안내와 디자인을 관리합니다.", scope: "event", layout: "workspace" },
  attendeePage: { label: "행사 페이지", title: "행사 페이지", scope: "event", layout: "workspace" },
  form: { label: "신청 양식", title: "신청 양식", scope: "event", layout: "workspace" },
  rewards: { label: "경품 지급", title: "경품 지급", scope: "event", layout: "workspace" },
  settings: { label: "행사 설정", title: "행사 설정", description: "행사 기본 정보, 운영 기능과 진행 단계를 관리합니다.", scope: "event", layout: "workspace" },
  reports: { label: "결과 보고서", title: "결과 보고서", description: "행사 통계와 현장 기록을 정리하고 결과 보고서를 작성합니다.", scope: "event", layout: "workspace" },
  analysis: { label: "기간 분석", title: "기간 분석", scope: "event", layout: "workspace" },
};

/**
 * Event rail order (reopened 2026-12-01, owner: MVP 운영 단순화; V3.3 2026-12-02): one flat list with no
 * group labels, in the order the work is done. 행사 설정 is the last row of the list (the fixed foot is
 * retired). Pages that live under one of these items (draws, rewards, photos,
 * analysis, attendeePage, participantImport) have no item of their own and light their
 * parent (railPageFor); 현장 모드 (live) keeps its route and code but is on no menu.
 */
export const EVENT_RAIL_PAGE_IDS: readonly ConsolePageId[] = [
  "overview", "participants", "messages", "content", "operations", "reports", "settings",
];

/**
 * Pages that exist and resolve but have no rail item of their own: each belongs to
 * a rail item (RAIL_PARENT) or, for 현장 모드, to none. Deep links, titles and the lit
 * parent keep working. Which of them draws a visible title on wide screens is decided by
 * ConsolePage (ENTERED_PAGE_IDS), not by this list.
 */
export const RAIL_HIDDEN_PAGE_IDS: readonly ConsolePageId[] = [
  "participantRegistration", "participantImport", "messageCompose", "attendeePage", "form", "programs", "booths", "draws", "rewards", "photos", "analysis", "live",
];

/**
 * Event features that make 프로그램 a work tab (and the programs search shortcut). `stamp` is not one of them: the server
 * accepts no stamp program, so a stamp-only event has nothing to manage there; its booth work is the 부스 tab (`stamp`).
 */
export const PROGRAM_TAB_FEATURES: readonly string[] = ["poll", "quiz", "qa", "draw", "survey", "photo", "board"];

const RAIL_PARENT: Partial<Record<ConsolePageId, ConsolePageId>> = {
  participantRegistration: "participants",
  participantImport: "participants",
  messageCompose: "messages",
  attendeePage: "content",
  form: "content",
  programs: "operations",
  booths: "operations",
  draws: "operations",
  rewards: "operations",
  photos: "reports",
  analysis: "reports",
};

/** Rail/menu label: the page label, so the menu, the page title and the links all use one name. */
export function railLabel(pageId: ConsolePageId): string {
  return CONSOLE_PAGES[pageId].label;
}

/** The rail item a page lights: itself, or the item that holds it (추첨·투표 → 행사 운영). */
export function railPageFor(pageId: ConsolePageId): ConsolePageId {
  return RAIL_PARENT[pageId] ?? pageId;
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

/**
 * Screens that draw no description line: the overview (its header reads the event instead), the "entered"
 * screens (a back link and a title) and the parked 현장 모드.
 */
const NO_DESCRIPTION_PAGE_IDS: readonly ConsolePageId[] = ["overview", "participantImport", "draws", "live"];

/** The one muted line under a page title: the description of the menu parent the page lives under. */
export function consolePageDescription(pageId: ConsolePageId): string | undefined {
  if (NO_DESCRIPTION_PAGE_IDS.includes(pageId)) return undefined;
  return CONSOLE_PAGES[railPageFor(pageId)].description;
}

const EVENT_MENU_TERMS: Partial<Record<ConsolePageId, string>> = {
  live: "당일 진행 무대 전광판 행사장 화면 컨트롤 룸 큐시트",
  overview: "운영 현황 대시보드 오늘 할 일 입장률",
  participants: "참가자 명단 승인 대기 참석자 검색 명찰 네임택 티켓 등록자 엑셀 CSV",
  participantRegistration: "참가 접수 신청 및 접수 접수 정책 접수 열기 접수 닫기 접수 마감 양식 게시 참가 확정 방식 자동 확정 운영자 승인 정원 재입장 연락처 인증 문의처",
  form: "신청 항목 신청 양식 항목 편집 필수 항목 등록 질문 필드 동의 문구 정보 수집 동의 양식 게시",
  participantImport: "명단 가져오기 업로드 엑셀 CSV 등록",
  messages: "문자 발송 SMS LMS MMS 알림톡 예약",
  operations: "출입 관리 체크인 입장 퇴장 데스크 부스 현장 운영 참여 프로그램",
  draws: "추첨 투표 당첨 룰렛 럭키번호 무대 순위",
  programs: "참여 프로그램 참여 이벤트 이벤트 퀴즈 투표 추첨 당첨 룰렛 럭키번호 설문 질문 게시판 사진 게임 전광판 대형 화면 행사장 화면 송출 띄우기",
  booths: "부스 스탬프 인증 방식 완주 부스 지도 부스 QR 운영 시간 수량",
  rewards: "경품 수령 지급",
  photos: "증빙 보관함 사진 ZIP",
  content: "행사 안내 참가자 화면 참가자 페이지 공지·안내 공지 공지사항 일정 프로그램 시간표 장소 오시는 길 안내 QR 안내판 배너 디자인 인쇄",
  attendeePage: "안내 QR 안내판 배너 디자인 인쇄 참가자 화면 참가자 페이지",
  settings: "행사 설정 기본 정보 진행 단계 운영 기능 사용 기능 행사 단계 기능",
  reports: "결과 보고서 PDF 인쇄 마감",
  analysis: "통계 기간별 일별 신청 입장",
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

const SETTINGS_MENU_SHORTCUTS = [
  { label: "행사 단계", terms: "진행 단계 단계 전환 기획 운영 준비 진행 중 종료 보관", target: "#settings-stage" },
  { label: "운영 기능", terms: "기능 켜기 끄기 사용 기능 운영 기능 저장 프로그램 기능", target: "#settings-features" },
];

/**
 * Screens that live under a rail item (reopened 2026-12-01, 메뉴 8개): they have no row of
 * their own, so a menu search for their name or work words leads to them from the item that holds them.
 * `pageId` lets the caller apply the screen's own visibility (feature switched off, no permission).
 */
const MENU_SUBPAGE_SHORTCUTS: ReadonlyArray<{ parent: ConsolePageId; pageId: ConsolePageId }> = [
  { parent: "participants", pageId: "participantRegistration" },
  { parent: "participants", pageId: "participantImport" },
  { parent: "content", pageId: "form" },
  { parent: "operations", pageId: "programs" },
  { parent: "operations", pageId: "booths" },
  { parent: "operations", pageId: "draws" },
  { parent: "operations", pageId: "rewards" },
  { parent: "reports", pageId: "photos" },
  { parent: "reports", pageId: "analysis" },
];

export type EventMenuShortcut = { label: string; href: string; pageId?: ConsolePageId };

/**
 * Search can lead to a screen or section under a visible rail item without adding rail rows:
 * the screens in MENU_SUBPAGE_SHORTCUTS (명단 가져오기, 추첨·투표, 경품 지급, 현장 사진, 기간 분석)
 * and the 행사 설정 sections. A result that stands for a screen carries its `pageId`.
 */
export function eventMenuShortcuts(pageId: ConsolePageId, eventId: string | undefined, query: string): EventMenuShortcut[] {
  if (!query.trim()) return [];
  const subpages = MENU_SUBPAGE_SHORTCUTS.filter((item) => item.parent === pageId).flatMap((item) => {
    const href = consolePageHref(item.pageId, eventId);
    const { label } = CONSOLE_PAGES[item.pageId];
    return href && matchesMenuWords(`${label} ${EVENT_MENU_TERMS[item.pageId] ?? ""}`, query) ? [{ label, href, pageId: item.pageId }] : [];
  });
  if (subpages.length) return subpages;
  if (pageId !== "settings") return [];
  const href = consolePageHref(pageId, eventId);
  if (!href) return [];
  return SETTINGS_MENU_SHORTCUTS.filter(({ label, terms }) => matchesMenuWords(`${label} ${terms}`, query))
    .map(({ label, target }) => ({ label, href: `${href}${target}` }));
}

/** Organization root destinations. Team lives in the operator menu. */
export const MAIN_PAGE_IDS: readonly ConsolePageId[] = ["events", "clients"];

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
    case "overview":
    case "participants":
    case "participantRegistration":
    case "participantImport":
    case "messages":
    case "messageCompose":
    case "operations":
    case "live":
    case "programs":
    case "booths":
    case "draws":
    case "photos":
    case "content":
    case "attendeePage":
    case "form":
    case "rewards":
    case "settings":
    case "reports":
    case "analysis": {
      const id = eventId?.trim();
      if (!id) return undefined;
      const base = `/console/events/${encodeURIComponent(id)}`;
      switch (pageId) {
        case "overview":
          return base;
        case "participants":
          return `${base}/participants`;
        case "participantRegistration":
          return `${base}/participants/registration`;
        case "participantImport":
          return `${base}/participants/import`;
        case "messages":
          return `${base}/messages`;
        case "messageCompose":
          return `${base}/messages/compose`;
        case "operations":
          return `${base}/operations`;
        case "live":
          return `${base}/live`;
        case "programs":
          return `${base}/programs`;
        case "booths":
          return `${base}/booths`;
        case "draws":
          return `${base}/draws`;
        case "photos":
          return `${base}/photos`;
        case "content":
          return `${base}/content`;
        case "attendeePage":
          return `${base}/page`;
        case "form":
          return `${base}/form`;
        case "rewards":
          return `${base}/rewards`;
        case "settings":
          return `${base}/settings`;
        case "reports":
          return `${base}/reports`;
        case "analysis":
          return `${base}/analysis`;
      }
    }
  }
}

export type ConsolePageResolution = {
  pageId: ConsolePageId;
  eventId?: string;
};

/**
 * Resolves a console pathname to its page. Query strings and hashes are
 * ignored. Only exact known routes classify: unknown descendants resolve to
 * `null` so arbitrary subpaths never masquerade as menu pages. The known
 * two-segment children are `participants/import`, `participants/registration`
 * and `messages/compose`. Only the event id segment is
 * decoded, inside a guard; undecodable segments resolve to `null`.
 *
 * No parent is returned: callers needing rail state derive the active
 * parent themselves (participantImport → participants).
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
  if (!rest) return { pageId: "overview", eventId };
  const segments = rest.split("/");
  if (segments.length === 1) {
    switch (segments[0]) {
      case "participants":
        return { pageId: "participants", eventId };
      case "messages":
        return { pageId: "messages", eventId };
      case "operations":
        return { pageId: "operations", eventId };
      case "live":
        return { pageId: "live", eventId };
      case "programs":
        return { pageId: "programs", eventId };
      case "booths":
        return { pageId: "booths", eventId };
      case "draws":
        return { pageId: "draws", eventId };
      case "photos":
        return { pageId: "photos", eventId };
      case "content":
        return { pageId: "content", eventId };
      case "page":
        return { pageId: "attendeePage", eventId };
      case "form":
        return { pageId: "form", eventId };
      case "rewards":
        return { pageId: "rewards", eventId };
      case "settings":
        return { pageId: "settings", eventId };
      case "reports":
        return { pageId: "reports", eventId };
      case "analysis":
        return { pageId: "analysis", eventId };
      default:
        return null;
    }
  }
  if (segments.length === 2 && segments[0] === "participants" && segments[1] === "import") {
    return { pageId: "participantImport", eventId };
  }
  if (segments.length === 2 && segments[0] === "messages" && segments[1] === "compose") {
    return { pageId: "messageCompose", eventId };
  }
  if (segments.length === 2 && segments[0] === "participants" && segments[1] === "registration") {
    return { pageId: "participantRegistration", eventId };
  }
  // The old 신청 항목 address only redirects (query and hash kept) to the 신청 양식 tab; it resolves there meanwhile.
  if (segments.length === 2 && segments[0] === "settings" && segments[1] === "fields") {
    return { pageId: "form", eventId };
  }
  return null;
}
