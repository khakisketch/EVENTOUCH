/**
 * The work tabs that live inside a screen (행사 설정, 참여 프로그램, 메시지): the one definition of their names, order and
 * ids. The workspace draws them (ConsoleSectionNav) and the first-entry skeleton holds their place before the workspace
 * exists (ConsoleRouteTabs, W2), both from these constants, so a renamed or added tab cannot leave the skeleton behind.
 *
 * What the skeleton cannot know yet it draws the common case for, and says so here:
 *  - `attentionLabel`: the label while the tab asks for attention; the skeleton draws `label`.
 *  - `rowWhen`: the whole row exists only when this holds; the skeleton draws it and the row goes when it turns out not to.
 *    (A known limit, docs/design-decisions.md W2.)
 *
 * Pure module: no React, no hooks.
 */
export type WorkTab = { id: string; label: string; attentionLabel?: string };

export type WorkTabsSpec = {
  /** Name of the tab row in the page header (ConsoleWorkTabs). */
  ariaLabel: string;
  /** Name of the tablist (ConsoleSectionNav label). */
  navLabel: string;
  tabs: readonly WorkTab[];
  rowWhen?: string;
};

/** Ids are the sr-only heading each panel registers with the tab strip (and the old #settings-* anchors keep their own ids). */
export const SETTINGS_TABS = {
  basics: { id: "settings-tab-basics", label: "기본 정보" },
  features: { id: "settings-tab-features", label: "운영 기능" },
  // 진행 단계 탭은 2026-12-14에 개요의 「진행 단계」 카드로 옮겼다(owner).
  stage: { id: "settings-tab-stage", label: "진행 단계" },
} as const satisfies Record<string, WorkTab>;

export const SETTINGS_WORK_TABS: WorkTabsSpec = {
  ariaLabel: "행사 설정 화면",
  navLabel: "행사 설정 업무",
  tabs: [SETTINGS_TABS.basics, SETTINGS_TABS.features],
};

export const PROGRAMS_TABS = {
  all: { id: "programs-all-heading", label: "전체 이벤트" },
  review: { id: "programs-review-heading", label: "응답·검토" },
} as const satisfies Record<string, WorkTab>;

export const PROGRAMS_WORK_TABS: WorkTabsSpec = {
  ariaLabel: "참여 프로그램 화면",
  navLabel: "참여 프로그램 업무",
  tabs: [PROGRAMS_TABS.all, PROGRAMS_TABS.review],
  rowWhen: "the account can manage the programs",
};

/** 포토 이벤트 with an event made: the photo grid is its review screen, so it holds the review tab's place and comes first. */
export const PHOTO_WORK_TABS: WorkTabsSpec = {
  ariaLabel: "포토 이벤트 화면",
  navLabel: "포토 이벤트 업무",
  tabs: [{ id: PROGRAMS_TABS.review.id, label: "참가자 사진" }, PROGRAMS_TABS.all],
  rowWhen: "the account can manage a photo event",
};
