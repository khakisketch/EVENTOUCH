/**
 * Console page registry: metadata ONLY.
 *
 * This module maps every console menu destination to its route and holds the one
 * definition of the event menu (EVENT_MENU_GROUPS, v1.3: the codex mockup's 8 sections, 2026-12-21;
  each section shows its pages as a tab row). It is not a permission authority: the rail, the server reads
 * and the command authorization stay authoritative. The rail, the phone menu, the
 * view switches, the unit tests and the browser audits all read their names, order and
 * routes from here, so no one of them spells a menu label.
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
  overview: { label: "행사 홈", title: "행사 홈", scope: "event", layout: "workspace" },
  participants: { label: "참가자 리스트", title: "참가자 리스트", description: "참가자를 확인하고 정보를 수정할 수 있습니다.", scope: "event", layout: "workspace" },
  participantOnsite: { label: "현장 등록", title: "현장 등록", description: "현장에 온 참가자를 바로 등록합니다.", scope: "event", layout: "workspace" },
  participantRegistration: { label: "참가 접수", title: "참가 접수", scope: "event", layout: "workspace" },
  participantImport: { label: "명단 가져오기", title: "명단 가져오기", scope: "event", layout: "workspace" },
  messages: { label: "보낸 내역", title: "보낸 내역", description: "보낸 문자·알림톡과 예약을 확인합니다.", scope: "event", layout: "workspace" },
  messageTemplates: { label: "템플릿 설정", title: "템플릿 설정", description: "보낼 문구를 만들어 두고, 「보내기」에서 쓸 템플릿을 켜고 끕니다.", scope: "event", layout: "workspace" },
  messageScheduled: { label: "보낸 내역", title: "보낸 내역", description: "예약한 메시지를 확인합니다.", scope: "event", layout: "workspace" },
  messageCompose: { label: "보내기", title: "보내기", description: "문자·사진 문자·알림톡을 보냅니다.", scope: "event", layout: "workspace" },
  operations: { label: "입장·퇴장", title: "참가자 입장·퇴장", description: "처리할 동작을 먼저 고르고, 참가자의 티켓 QR을 스캔하세요.", scope: "event", layout: "workspace" },
  live: { label: "현장 모드", title: "현장 모드", scope: "event", layout: "workspace" },
  liveBoard: { label: "라이브 이벤트 현황", title: "라이브 이벤트 현황", description: "준비된 이벤트를 누르고 띄울 화면을 고르면 바로 실행됩니다. 새 이벤트는 「＋ 만들기」, 고치기는 카드의 「설정」에서 합니다.", scope: "event", layout: "workspace" },
  programsScene: { label: "전광판 장면", title: "전광판 장면", description: "환영 인사·안내·쉬는 시간처럼 대형 화면에 띄울 장면을 만듭니다. 띄우기는 라이브 이벤트 현황에서 합니다.", scope: "event", layout: "workspace" },
  programs: { label: "라이브 이벤트", title: "전체 이벤트 목록", description: "투표·퀴즈·추첨 같은 이벤트를 만들고 행사장 화면에 띄웁니다.", scope: "event", layout: "workspace" },
  programsDraw: { label: "럭키드로우", title: "럭키드로우", description: "럭키드로우·룰렛·럭키번호를 만들고 무대에서 추첨합니다.", scope: "event", layout: "workspace" },
  programsPoll: { label: "투표/설문", title: "투표/설문", description: "투표와 설문을 만들고 결과를 확인합니다.", scope: "event", layout: "workspace" },
  programsQuiz: { label: "퀴즈", title: "퀴즈", description: "퀴즈를 만들고 채점해 순위를 확인합니다.", scope: "event", layout: "workspace" },
  programsQa: { label: "Q&A", title: "Q&A", description: "참가자 질문을 받아 승인하고 답변합니다.", scope: "event", layout: "workspace" },
  programsSurvey: { label: "만족도 평가", title: "만족도 평가", description: "만족도 설문을 만들고 응답을 확인합니다.", scope: "event", layout: "workspace" },
  programsPhoto: { label: "포토 이벤트", title: "포토 이벤트", description: "참가자가 올린 사진을 받아 승인합니다.", scope: "event", layout: "workspace" },
  programsBoard: { label: "행사 게시판", title: "행사 게시판", description: "참가자 게시글을 받아 공개할 글을 고릅니다.", scope: "event", layout: "workspace" },
  booths: { label: "부스 이용 인증형", title: "부스 이용 인증형", description: "부스 이용을 인증하면 스탬프를 받는 방식으로 운영합니다.", scope: "event", layout: "workspace" },
  // Owner 2026-12-25: 스탬프 완주 경품 and 부스 지도 sat under the booth list where nobody found them; each is its own menu row.
  boothsGoal: { label: "스탬프 완주 경품", title: "스탬프 완주 경품", description: "부스를 몇 곳 인증하면 어떤 경품을 줄지 정합니다.", scope: "event", layout: "workspace" },
  boothsMap: { label: "부스 지도", title: "부스 지도", description: "배치도를 올리고 부스 위치를 찍어 참가자 화면에 게시합니다.", scope: "event", layout: "workspace" },
  boothsStaff: { label: "스탭 인증형", title: "스탭 인증형", description: "스탭이 확인해 주면 스탬프를 받는 방식으로 운영합니다.", scope: "event", layout: "workspace" },
  draws: { label: "경품 추첨", title: "경품 추첨", scope: "event", layout: "workspace" },
  drawsRoulette: { label: "모바일 룰렛", title: "모바일 룰렛", scope: "event", layout: "workspace" },
  drawsLucky: { label: "럭키 번호", title: "럭키 번호", scope: "event", layout: "workspace" },
  drawsVote: { label: "팀 투표", title: "팀 투표", scope: "event", layout: "workspace" },
  photos: { label: "현장 사진 관리", title: "현장 사진 관리", description: "행사 현장 사진을 모아 보관하고 결과 보고서에 쓸 사진을 고릅니다.", scope: "event", layout: "workspace" },
  content: { label: "공지사항", title: "공지사항", description: "행사 참가자에게 전달하는 공지를 작성하고 관리합니다.", scope: "event", layout: "workspace" },
  contentProgram: { label: "타임테이블", title: "타임테이블", description: "참가자 화면의 행사 안내에 보이는 타임테이블 이미지와 상세 프로그램을 관리합니다.", scope: "event", layout: "workspace" },
  contentVenue: { label: "행사장 정보", title: "행사장 정보", description: "참가자 화면에 보이는 행사장 위치와 오시는 길을 관리합니다.", scope: "event", layout: "workspace" },
  attendeePage: { label: "페이지 꾸미기", title: "페이지 꾸미기", description: "참가자가 휴대폰에서 보는 행사 화면의 모양과 메뉴를 꾸밉니다.", scope: "event", layout: "workspace" },
  form: { label: "참가자 양식 설정", title: "참가자 양식 설정", description: "참가 신청서에서 받을 항목과 접수 방식을 설정합니다.", scope: "event", layout: "workspace" },
  rewards: { label: "경품 지급", title: "경품 지급", scope: "event", layout: "workspace" },
  settings: { label: "기본 설정", title: "기본 설정", description: "행사 기본 정보와 운영 기능을 관리합니다.", scope: "event", layout: "workspace" },
  reports: { label: "보고서", title: "사진 보고서", description: "행사 통계와 현장 기록을 정리하고 결과 보고서를 작성합니다.", scope: "event", layout: "workspace" },
  analysis: { label: "기간 분석", title: "기간 분석", scope: "event", layout: "workspace" },
  screensStatus: { label: "실시간 화면 보기", title: "실시간 화면 보기", description: "행사 대형 화면과 별도 모니터 화면이 지금 무엇을 보여 주는지 실시간으로 확인합니다.", scope: "event", layout: "workspace" },
};

export type EventMenuGroup = {
  id: string;
  /** The section name, as the codex mockup spells it (2026-12-21). */
  label: string;
  items: readonly ConsolePageId[];
};

/**
 * The event menu, v1.3 (owner 2026-12-21: 메뉴를 codex 시안 8개로): 8 flat rail items in the mockup's order (행사 홈 · 참가자·출입 ·
 * 문자·알림톡 · 라이브 이벤트 · 부스·포토 · 행사 안내 페이지 · 사진 보고서, then 행사 설정), no group headings. This reverses the
 * 2026-12-17 "proposal p21, 7 groups" rule. Each item is a SECTION: its pages (`items`) show as a tab row at the top of every page
 * of the section, and the rail item opens the section's first visible page. A page is the tab label; no route was removed or renamed.
 * This is the one definition: the rail, the phone menu, the tab row, the tests and the audits read it, so nothing else spells a label.
 */
export const EVENT_MENU_GROUPS: readonly EventMenuGroup[] = [
  { id: "home", label: "행사 홈", items: ["overview"] },
  { id: "participants", label: "참가자·출입", items: ["operations", "participants", "participantOnsite"] },
  { id: "messages", label: "문자·알림톡", items: ["messageCompose", "messages", "messageTemplates"] },
  // 2026-12-22 owner: 「라이브 이벤트 현황이 있는데 라이브 이벤트가 또 있으면 이상하다. 하나의 화면으로」 — 이 묶음은 현황 한 화면이다(탭 막대 없음).
  // 종류별 설정 화면은 LIVE_BOARD_SETTING_PAGE_IDS: 메뉴·탭에는 없고 현황 카드의 「설정」에서 들어가며, 위에 「라이브 이벤트 현황」 돌아가기가 있다.
  { id: "live", label: "라이브 이벤트", items: ["liveBoard"] },
  { id: "booths", label: "부스·포토", items: ["booths", "boothsStaff", "boothsGoal", "boothsMap", "programsPhoto"] },
  { id: "guide", label: "행사 안내 페이지", items: ["attendeePage", "content", "contentProgram", "contentVenue", "programsBoard"] },
  { id: "report", label: "사진 보고서", items: ["reports", "photos"] },
  { id: "settings", label: "행사 설정", items: ["settings", "form"] },
];

/**
 * The tab names of a section as the codex mockup spells them (2026-12-21): 부스·포토 → 「부스 운영 / 포토 참여」,
 * 행사 안내 페이지 → 「페이지 구성 / 화면 디자인 / 공지 관리」. A tab opens its first page; the other pages of the tab stay one click away
 * (the chips under the tab row, and the rail's page list), so no page was removed. `view` marks two tabs that share one page (페이지 구성 and
 * 화면 디자인 are the two halves of 페이지 꾸미기, told apart by `?view=`). The pages keep their own names (부스 이용 인증형 · 스탭 인증형 · 포토 이벤트 …).
 */
export type SectionTabGroup = { id: string; label: string; pages: readonly ConsolePageId[]; view?: "compose" | "design" };
export const SECTION_TAB_GROUPS: Readonly<Record<string, readonly SectionTabGroup[]>> = {
  booths: [
    { id: "booth", label: "부스 운영", pages: ["booths", "boothsStaff", "boothsGoal", "boothsMap"] },
    { id: "photo", label: "포토 참여", pages: ["programsPhoto"] },
  ],
  guide: [
    { id: "compose", label: "페이지 구성", pages: ["attendeePage"], view: "compose" },
    { id: "design", label: "화면 디자인", pages: ["attendeePage"], view: "design" },
    { id: "notice", label: "공지 관리", pages: ["content", "contentProgram", "contentVenue", "programsBoard"] },
  ],
};

/**
 * 라이브 이벤트 현황의 설정 화면들(owner 2026-12-22): 메뉴 행도 탭도 없고, 현황 카드의 「설정」·「＋ 만들기」로 들어간다. 주소·기능은 그대로이고,
 * 화면 위에 「라이브 이벤트 현황」 돌아가기(ConsolePage back)가 붙으며 메뉴는 「라이브 이벤트」를 밝힌다.
 */
export const LIVE_BOARD_SETTING_PAGE_IDS: readonly ConsolePageId[] = [
  "programs", "programsDraw", "programsPoll", "programsQuiz", "programsQa", "programsSurvey", "programsScene", "screensStatus",
  "draws", "drawsRoulette", "drawsLucky", "drawsVote", "rewards",
];

/** Every menu row in menu order, without its group. */
export const EVENT_RAIL_PAGE_IDS: readonly ConsolePageId[] = EVENT_MENU_GROUPS.flatMap((group) => group.items);

/** The group a menu row sits in. */
export function menuGroupOf(pageId: ConsolePageId): EventMenuGroup | undefined {
  return EVENT_MENU_GROUPS.find((group) => group.items.includes(pageId));
}

/** The section a page belongs to, also for a page that only lives under a tab (경품 지급 → 라이브 이벤트): the tab that holds it decides. */
export function sectionOf(pageId: ConsolePageId, context?: MenuVisibilityContext): EventMenuGroup | undefined {
  return menuGroupOf(railPageFor(pageId, context));
}

/** The tabs of a section that are drawn: the pages whose permission and feature allow them. */
export function visibleSectionPages(group: EventMenuGroup, context: MenuVisibilityContext): ConsolePageId[] {
  return group.items.filter((pageId) => isMenuPageVisible(pageId, context));
}

/**
 * Pages that exist and resolve but have no menu row of their own: each lives under a row (RAIL_PARENT) or, for
 * 참여 프로그램 전체 and 현장 모드, under none. Deep links, titles and the lit row keep working.
 */
export const RAIL_HIDDEN_PAGE_IDS: readonly ConsolePageId[] = [
  "participantRegistration", "participantImport", "draws", "drawsVote", "drawsRoulette", "drawsLucky", "rewards", "analysis", "live", "messageScheduled",
  "programs", "programsDraw", "programsPoll", "programsQuiz", "programsQa", "programsSurvey", "programsScene", "screensStatus",
];

/**
 * Event features that make a participation program screen usable (and the 참여 프로그램 전체 shortcut). `stamp` is not one
 * of them: the server accepts no stamp program, so a stamp-only event has nothing to manage there; its booth work is
 * the 부스 이용 인증형·스탭 인증형 rows (`stamp`).
 */
export const PROGRAM_TAB_FEATURES: readonly string[] = ["poll", "quiz", "qa", "draw", "survey", "photo", "board"];

/**
 * The program kinds behind the thin `/programs/{kind}` routes: one menu row each, the same work screen filtered
 * to that kind (a program module type; "draw" and "poll" also own the stage items of the draws screen).
 */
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
 * The event feature that switches a menu row on. A row of a feature that is off is not drawn (the screen under a direct
 * address still reads its own safe notice). The per-screen 사용함/사용안함 switch of the proposal is a later change; until then the
 * features stay in 기본 설정 › 운영 기능 and a feature that is off keeps its rows out of the menu, as before.
 */
export const ITEM_FEATURE: Partial<Record<ConsolePageId, string>> = {
  programsDraw: "draw",
  programsPoll: "poll",
  programsQuiz: "quiz",
  programsQa: "qa",
  programsSurvey: "survey",
  programsPhoto: "photo",
  programsBoard: "board",
  booths: "stamp",
  boothsStaff: "stamp",
  boothsGoal: "stamp",
  boothsMap: "stamp",
};
/**
 * Screens that carry the 「사용함/사용안함」 switch at the top (v1.2 step 5, proposal p41~p83): the row is always in the menu (owner), and the
 * switch is the same stored event feature as 「기본 설정 › 운영 기능」. 부스 이용 인증형 and 스탭 인증형 share `stamp`.
 */
// 스탬프 완주 경품 and 부스 지도 are parts of the stamp feature, not screens that switch it: the 사용설정 block stays on the two booth rows.
export const MENU_USE_FEATURE: Partial<Record<ConsolePageId, string>> = Object.fromEntries(
  Object.entries({ ...ITEM_FEATURE, contentVenue: "venue" }).filter(([page]) => page !== "boothsGoal" && page !== "boothsMap"));
/** Pages under a row that exist only while a feature is on: 경품 지급 tab by `reward`, 무대 진행 tab by `draw`, 순위 투표 tab by `poll`. */
const PAGE_FEATURE_ANY: Partial<Record<ConsolePageId, readonly string[]>> = {
  rewards: ["reward"],
  draws: ["draw", "poll"],
  drawsVote: ["poll"],
  drawsRoulette: ["draw"],
  drawsLucky: ["draw"],
  programs: PROGRAM_TAB_FEATURES,
  screensStatus: ["screen"],
  programsScene: ["screen"],
};
/**
 * v1.2 step 5 (owner): the feature rows (럭키드로우 … 스탭 인증형) are always in the menu; their screen carries the 사용함/사용안함 switch.
 * Which row holds a shared screen (경품 지급, 무대 진행) still follows the features that are on: a row "serves" a screen only while its
 * own feature is on (railPageFor).
 */
const ROW_SERVES_FEATURE: Partial<Record<ConsolePageId, readonly string[]>> = {
  ...PAGE_FEATURE_ANY,
  ...Object.fromEntries(Object.entries(ITEM_FEATURE).map(([page, feature]) => [page, [feature as string]])),
};

/**
 * What decides a row's visibility, all of it already known to the shell: the event's features and the account's evidence-photo
 * permission. The server still decides every read and write; this only keeps a row that leads to nothing out of the menu.
 */
export type MenuVisibilityContext = { features: readonly string[]; canManageEvidencePhotos: boolean };

export function isMenuPageVisible(pageId: ConsolePageId, context: MenuVisibilityContext): boolean {
  if (pageId === "photos" && !context.canManageEvidencePhotos) return false;
  const needed = PAGE_FEATURE_ANY[pageId];
  return needed ? needed.some((feature) => context.features.includes(feature)) : true;
}

/** A section is drawn only while at least one of its tabs is. */
export function visibleMenuGroups(context: MenuVisibilityContext): EventMenuGroup[] {
  return EVENT_MENU_GROUPS
    .map((group) => ({ ...group, items: group.items.filter((pageId) => isMenuPageVisible(pageId, context)) }))
    .filter((group) => group.items.length > 0);
}

const RAIL_PARENT: Partial<Record<ConsolePageId, ConsolePageId>> = {
  participantRegistration: "form",
  participantImport: "participants",
  draws: "programsDraw",
  rewards: "programsDraw",
  drawsVote: "programsPoll",
  drawsRoulette: "programsDraw",
  drawsLucky: "programsDraw",
  analysis: "overview",
  // 예약은 「보낸 내역」의 「예약」에서 본다(2026-12-23): 옛 대기 목록 주소는 그 칸이 눌린 같은 목록이다.
  messageScheduled: "messages",
  // 라이브 이벤트 현황의 설정 화면들은 현황 행을 밝힌다(2026-12-22).
  programs: "liveBoard",
  programsDraw: "liveBoard",
  programsPoll: "liveBoard",
  programsQuiz: "liveBoard",
  programsQa: "liveBoard",
  programsSurvey: "liveBoard",
  programsScene: "liveBoard",
  screensStatus: "liveBoard",
};

/** Rail/menu label: the page label, so the menu, the page title and the links all use one name. */
export function railLabel(pageId: ConsolePageId): string {
  return CONSOLE_PAGES[pageId].label;
}

/**
 * A page whose row can be hidden by a feature that is off picks the first visible row of its list instead of its fixed parent:
 * 경품 지급 also serves stamp-goal and exit-scan rewards (server/operations.js), so with 추첨 off and 경품 on it hangs under the
 * booth rows (or, with 스탬프 off too, under 입장·퇴장 현황); 무대 진행 and 경품 지급 under 투표/설문 when only 투표 is on.
 */
const PARENT_CANDIDATES: Partial<Record<ConsolePageId, readonly ConsolePageId[]>> = {
  rewards: ["programsDraw", "booths", "boothsStaff", "operations"],
  draws: ["programsDraw", "programsPoll"],
};

/**
 * The menu row a page lights: itself, or the row that holds it (경품 지급 → 럭키드로우). A page with no row lights none.
 * With the visibility context the row is one that is drawn (see PARENT_CANDIDATES); without it the fixed parent.
 */
export function railPageFor(pageId: ConsolePageId, context?: MenuVisibilityContext): ConsolePageId {
  let row = directParent(pageId, context);
  // A parent that itself has no row (럭키드로우 → 라이브 이벤트 현황 since 2026-12-22) hands over to its own parent.
  for (let hops = 0; hops < 3 && row !== pageId && !EVENT_RAIL_PAGE_IDS.includes(row) && RAIL_PARENT[row]; hops += 1) row = RAIL_PARENT[row] as ConsolePageId;
  return row;
}

function directParent(pageId: ConsolePageId, context?: MenuVisibilityContext): ConsolePageId {
  const candidates = PARENT_CANDIDATES[pageId];
  if (context && candidates) {
    const serves = (candidate: ConsolePageId) => {
      if (!isMenuPageVisible(candidate, context)) return false;
      const needed = ROW_SERVES_FEATURE[candidate];
      return needed ? needed.some((feature) => context.features.includes(feature)) : true;
    };
    return candidates.find(serves) ?? candidates[0];
  }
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
 * Screens that draw no description line: the dashboard (its header reads the event instead), the 입장·퇴장 현황 desk
 * header, the "entered" screens (a back link and a title) and the parked 현장 모드.
 */
// 참여 프로그램 전체(/programs) has no row of its own any more, so it keeps the compact first screen it had as a child of 행사 운영.
// 문자·알림톡 세 화면은 제목만으로 하는 일이 보인다(2026-12-23 owner 시안).
const NO_DESCRIPTION_PAGE_IDS: readonly ConsolePageId[] = ["overview", "participantImport", "live", "messageCompose", "messages", "messageTemplates", "messageScheduled"];

/** The one muted line under a page title: the description of the menu row the page lives under. */
export function consolePageDescription(pageId: ConsolePageId): string | undefined {
  if (NO_DESCRIPTION_PAGE_IDS.includes(pageId)) return undefined;
  // A settings page of the live board keeps its own line (or its old row's: 경품 추첨 → 럭키드로우), never the board's.
  if (LIVE_BOARD_SETTING_PAGE_IDS.includes(pageId)) return CONSOLE_PAGES[pageId].description ?? CONSOLE_PAGES[directParent(pageId)].description;
  return CONSOLE_PAGES[railPageFor(pageId)].description;
}

/**
 * Words that find a row besides its name: the proposal's work words and the names this console used before v1.2
 * (개요, 행사 운영, 행사 페이지, 접수·입장, 프로그램, 추첨·투표, 신청 양식, 일정, 장소 …), so an old habit still finds the new row.
 */
const EVENT_MENU_TERMS: Partial<Record<ConsolePageId, string>> = {
  live: "당일 진행 무대 전광판 행사장 화면 컨트롤 룸 큐시트",
  liveBoard: "라이브 이벤트 현황 라이브 진행 실행 바로 실행 지금 화면 발표 화면 HDMI 대형 화면 띄우기 내리기 퀴즈 추첨 투표 Q&A 만족도 장면 순위 럭키드로우 경품 룰렛 럭키번호 설문 전광판 장면 질문 만들기 설정 참여 프로그램",
  programsScene: "전광판 장면 장면 만들기 환영 화면 안내 화면 쉬는 시간 슬라이드 대형 화면",
  // 진행 단계는 2026-12-14부터 개요의 「진행 단계」 카드에서 바꾼다(owner): 단계 낱말은 행사 설정이 아니라 개요로 찾는다.
  overview: "개요 대시보드 운영 현황 오늘 할 일 입장률 진행 단계 행사 단계 단계 전환 기간 분석 통계 기간별 일별",
  participants: "참가자 명단 명단 승인 대기 참석자 검색 명찰 네임택 티켓 등록자 엑셀 CSV 명단 가져오기 업로드",
  participantOnsite: "현장 등록 현장 접수 참가자 추가 신규 등록 바로 등록",
  participantRegistration: "참가 접수 신청 및 접수 접수 정책 접수 열기 접수 닫기 접수 마감 양식 게시 참가 확정 방식 자동 확정 운영자 승인 정원 재입장 연락처 인증 문의처",
  form: "참가 신청 신청 항목 신청 양식 항목 편집 필수 항목 등록 질문 필드 동의 문구 정보 수집 동의 양식 게시 참가 접수 접수 열기 접수 닫기 확정 방식 정원",
  participantImport: "명단 가져오기 업로드 엑셀 CSV 등록",
  messageCompose: "메시지 문자 발송 작성 쓰기 보내기 SMS LMS MMS 사진 문자 알림톡 카카오",
  messages: "메시지 문자 발송 SMS LMS MMS 알림톡 예약 예약 발송 대기 예약 취소 발송 관리 발송 기록 발송 내역 보낸 내역 실패",
  messageTemplates: "메시지 템플릿 문구 안내 문자 관리 자동 안내 자동 발송 알림 문구 카카오 검수 승인",
  messageScheduled: "메시지 발송 예정 예약 발송 대기 예약 목록",
  screensStatus: "실시간 화면 보기 대형 화면 현황 독립 모니터 별도 모니터 전광판 행사장 화면 실시간 지금 보여 주는 화면 연결 상태 미리보기",
  operations: "행사 운영 운영 현황 입장·퇴장 현황 접수·입장 접수 입장 출입 관리 체크인 체크아웃 입장 퇴장 데스크 현장 운영 펄스 QR 스캔",
  draws: "경품 추첨 럭키드로우 당첨 돌리기 멈추기 무대 추첨 응모 추첨 무대 진행",
  drawsRoulette: "모바일 룰렛 룰렛 경품 확률 참가자 폰 돌리기",
  drawsLucky: "럭키 번호 럭키번호 번호 발급 공개 사전 배정",
  drawsVote: "팀 투표 순위 투표 득표 무대 투표",
  programs: "행사 운영 프로그램 참여 프로그램 참여 이벤트 이벤트 전체 프로그램 전광판 대형 화면 행사장 화면 송출 띄우기 응답 검토",
  programsDraw: "행사 운영 프로그램 참여 프로그램 추첨 당첨 룰렛 럭키번호 경품 지급 경품 무대 진행 럭키드로우·투표 이벤트",
  programsPoll: "행사 운영 프로그램 참여 프로그램 투표 설문 선택형 투표 득표순 보기 팀 투표 이벤트",
  programsQuiz: "행사 운영 프로그램 참여 프로그램 퀴즈 주관식 채점 정답 이벤트",
  programsQa: "행사 운영 프로그램 참여 프로그램 질문 답변 Q&A 이벤트",
  programsSurvey: "행사 운영 프로그램 참여 프로그램 만족도 만족도 조사 설문 평가 이벤트",
  programsPhoto: "행사 운영 프로그램 참여 프로그램 사진 참여 사진 승인 포토 이벤트 이벤트",
  programsBoard: "행사 운영 프로그램 참여 프로그램 게시판 참여 게시판 응원 후기 글 이벤트",
  booths: "행사 운영 부스 스탬프 스탬프 투어 인증 방식 완주 부스 지도 부스 QR 운영 시간 수량 부스 이용 인증",
  boothsGoal: "행사 운영 부스 스탬프 스탬프 투어 완주 완주 경품 경품 이용권 시작 이용권",
  boothsMap: "행사 운영 부스 지도 배치도 부스 위치 지도 게시",
  boothsStaff: "행사 운영 부스 스탬프 스탬프 투어 스탭 스태프 인증 방식 스탭 인증 완주",
  rewards: "행사 운영 경품 수령 지급",
  photos: "결과 보고서 현장 사진 증빙 보관함 사진 ZIP",
  content: "행사 페이지 행사 안내 참가자 화면 참가자 페이지 공지·안내 공지 공지사항 알림 스토리",
  contentProgram: "행사 페이지 일정 프로그램 시간표 타임테이블 상세 프로그램 위치 프로그램 목록 이미지",
  contentVenue: "행사 페이지 장소 오시는 길 지도 행사장 정보 약도 주차",
  attendeePage: "페이지 꾸미기 행사 페이지 홈 화면 디자인 홈 모양 키비주얼 색 홈 메뉴 안내 QR 안내판 배너 디자인 인쇄 참가자 화면 참가자 페이지",
  settings: "행사 설정 기본 정보 기본 설정 운영 기능 사용 기능 기능 행사 이름 일시 장소 사용설정",
  reports: "결과 보고서 보고서 PDF 인쇄 마감 행사 마감 리포트",
  analysis: "결과 보고서 통계 기간별 일별 신청 입장 기간 분석",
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
  { label: "운영 기능", terms: "기능 켜기 끄기 사용 기능 운영 기능 저장 프로그램 기능", target: "#settings-features" },
];

/**
 * Screens that live under a menu row: they have no row of their own, so a menu search for their name or work words leads to
 * them from the row that holds them. `pageId` lets the caller apply the screen's own visibility (feature switched off, no permission).
 * 참여 프로그램 전체 (the all-kinds list that the overview and the reminders link to) hangs under the dashboard.
 */
const MENU_SUBPAGE_SHORTCUTS: ReadonlyArray<{ parent: ConsolePageId; pageId: ConsolePageId }> = [
  { parent: "overview", pageId: "analysis" },
  { parent: "participants", pageId: "participantImport" },
  { parent: "form", pageId: "participantRegistration" },
  // 라이브 이벤트 현황의 설정 화면들(2026-12-22): 메뉴 검색이 현황 행 아래에서 찾아 준다.
  ...LIVE_BOARD_SETTING_PAGE_IDS.map((pageId) => ({ parent: "liveBoard" as ConsolePageId, pageId })),
];

export type EventMenuShortcut = { label: string; href: string; pageId?: ConsolePageId };

/**
 * Search can lead to a screen or section under a visible menu row without adding rows: the screens in MENU_SUBPAGE_SHORTCUTS
 * (기간 분석, 참여 프로그램 전체, 명단 가져오기, 참가 접수, 무대 진행, 경품 지급, 순위 투표) and the 기본 설정 sections.
 * A result that stands for a screen carries its `pageId`.
 */
export function eventMenuShortcuts(pageId: ConsolePageId, eventId: string | undefined, query: string, context?: MenuVisibilityContext): EventMenuShortcut[] {
  if (!query.trim()) return [];
  const parentOf = (item: { parent: ConsolePageId; pageId: ConsolePageId }) => (context && PARENT_CANDIDATES[item.pageId] ? railPageFor(item.pageId, context) : item.parent);
  const subpages = MENU_SUBPAGE_SHORTCUTS.filter((item) => parentOf(item) === pageId).flatMap((item) => {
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
