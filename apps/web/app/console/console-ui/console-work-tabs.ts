/** 옛 참여 프로그램 화면 안의 탭 이름과 순서. */
export type WorkTab = { id: string; label: string };

export type WorkTabsSpec = {
  /** Name of the tab row in the page header (ConsoleWorkTabs). */
  ariaLabel: string;
  /** Name of the tablist (ConsoleSectionNav label). */
  navLabel: string;
  tabs: readonly WorkTab[];
};

export const PROGRAMS_TABS = {
  all: { id: "programs-all-heading", label: "전체 이벤트" },
  review: { id: "programs-review-heading", label: "응답·검토" },
} as const satisfies Record<string, WorkTab>;

export const PROGRAMS_WORK_TABS: WorkTabsSpec = {
  ariaLabel: "참여 프로그램 화면",
  navLabel: "참여 프로그램 업무",
  tabs: [PROGRAMS_TABS.all, PROGRAMS_TABS.review],
};

/** 포토 이벤트 with an event made: the photo grid is its review screen, so it holds the review tab's place and comes first. */
export const PHOTO_WORK_TABS: WorkTabsSpec = {
  ariaLabel: "포토 이벤트 화면",
  navLabel: "포토 이벤트 업무",
  tabs: [{ id: PROGRAMS_TABS.review.id, label: "참가자 사진" }, PROGRAMS_TABS.all],
};
