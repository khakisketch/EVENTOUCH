import type { JSX } from "react";
import type { ConsolePageId } from "./console-navigation";

/**
 * One outline icon per event page (v1.2, the proposal's 24 rows): beside the name on the wide rail and the phone menu,
 * and alone on the collapsed rail. 24x24 line icons that take their colour from the row (stroke: currentColor in globals.css).
 */
type MenuIcon = (props: { className?: string }) => JSX.Element;

function icon(paths: JSX.Element): MenuIcon {
  return function MenuRowIcon({ className }) {
    return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className}>{paths}</svg>;
  };
}

export const MENU_ICONS: Partial<Record<ConsolePageId, MenuIcon>> = {
  overview: icon(<><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></>),
  participants: icon(<><circle cx="9" cy="8" r="3" /><path d="M3 20.25c0-3.15 2.7-5.25 6-5.25s6 2.1 6 5.25M16 5.5a3 3 0 0 1 0 5.8M18 20.25c0-2.4-1-4.2-3-5" /></>),
  participantOnsite: icon(<><circle cx="9.5" cy="8" r="3" /><path d="M3.5 20.25c0-3.15 2.7-5.25 6-5.25 1.3 0 2.5.4 3.4 1M18 12.5v6M15 15.5h6" /></>),
  operations: icon(<path d="M4 7V4h3m10 0h3v3m0 10v3h-3M7 20H4v-3M4 12h16" />),
  programsDraw: icon(<><rect x="4" y="9" width="16" height="11" rx="1" /><path d="M12 9v11M3 9h18M12 9c-2-4-6-3-5 0M12 9c2-4 6-3 5 0" /></>),
  programsPoll: icon(<path d="M4 20V10m6 10V4m6 16v-7M3 20.25h18" />),
  programsQuiz: icon(<><circle cx="12" cy="12" r="8.25" /><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.8.5-1.2 1-1.2 1.900M12 16.700h.01" /></>),
  programsQa: icon(<path d="M4.5 5.5h15v10.5H12l-4.5 3.500V16h-3zM10 9.500a2 2 0 1 1 3 1.700c-.6.4-1 .7-1 1.3" />),
  programsSurvey: icon(<><circle cx="12" cy="12" r="8.25" /><path d="M8.5 14c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2M9 9.800h.01M15 9.800h.01" /></>),
  messageTemplates: icon(<path d="M6.5 3.750h8l3.5 3.500v13h-11.500zM14.5 3.750v3.500H18M9 12h6M9 15.500h6" />),
  messageCompose: icon(<path d="M4.500 19.500l1-4L16 5a2.100 2.100 0 0 1 3 3L8.500 18.500zM14 7l3 3" />),
  programs: icon(<path d="M9 6.500h11M9 12h11M9 17.500h11M4 6.500h.01M4 12h.01M4 17.500h.01" />),
  messages: icon(<path d="M4 6.500h16v11H4zM4.5 7.5 12 13l7.5-5.5" />),
  liveBoard: icon(<><rect x="3.500" y="4.500" width="17" height="11" rx="1.500" /><path d="M10 7.500v5l4.500-2.500zM8 19.500h8M12 15.500v4" /></>),
  programsScene: icon(<><rect x="3.500" y="4.500" width="17" height="11" rx="1.500" /><path d="M7 12.500l3-3 2.500 2.500L15 9l2 3.500M8 19.500h8M12 15.500v4" /></>),
  screensStatus: icon(<><rect x="3.500" y="4.500" width="17" height="11" rx="1.500" /><path d="M8 19.500h8M12 15.500v4M7.500 10h2l1.500-2.500 2 5 1.500-2.500h2" /></>),
  messageScheduled: icon(<><circle cx="12" cy="12" r="8.25" /><path d="M12 7.500V12l3 2" /></>),
  booths: icon(<path d="M6 21V4M6 4.500h11l-2 3.5 2 3.500H6" />),
  boothsStaff: icon(<><rect x="4" y="5" width="16" height="14" rx="2" /><circle cx="9.5" cy="11" r="2" /><path d="M6.5 16c.5-1.5 1.6-2.2 3-2.200s2.5.7 3 2.200M14.5 10h3M14.5 13h3" /></>),
  boothsGoal: icon(<><path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" /><path d="M8 6H5v1.500a3 3 0 0 0 3 3M16 6h3v1.500a3 3 0 0 1-3 3M12 13v4M8.500 20h7" /></>),
  boothsMap: icon(<><path d="M9 5 4 7v12l5-2 6 2 5-2V5l-5 2-6-2Z" /><path d="M9 5v12M15 7v12" /></>),
  programsPhoto: icon(<><path d="M4 8h3.500l1.5-2.500h6L16.5 8H20v11H4z" /><circle cx="12" cy="13" r="3.250" /></>),
  settings: icon(<path d="M4 7h9m4 0h3M4 17h3m4 0h9M15 4.500v5M9 14.500v5" />),
  form: icon(<><rect x="5" y="4.5" width="14" height="16" rx="2" /><path d="M9 4.500V3.500h6v1M8.5 10h7M8.5 13.500h7M8.5 17h4" /></>),
  content: icon(<path d="M4 10v4h3l7 4V6L7 10zM17.5 9.500a3.5 3.5 0 0 1 0 5" />),
  contentProgram: icon(<><rect x="3.750" y="5.250" width="16.5" height="15" rx="2" /><path d="M8 3.750v3M16 3.750v3M3.750 9.250h16.500M8 13h3M8 16.500h3" /></>),
  contentVenue: icon(<><path d="M12 21s6.5-5.7 6.5-11a6.5 6.5 0 0 0-13 0C5.5 15.3 12 21 12 21Z" /><circle cx="12" cy="10" r="2.250" /></>),
  programsBoard: icon(<path d="M4 5.500h12v8H9l-3.5 3v-3H4zM18 9.500h2v9.500l-2.5-2H11" />),
  attendeePage: icon(<><rect x="7" y="3.750" width="10" height="16.5" rx="2" /><path d="M10.5 17.500h3" /></>),
  photos: icon(<><rect x="3.750" y="5" width="16.5" height="14" rx="2" /><circle cx="9" cy="10" r="1.5" /><path d="m4 17 5-4.5 3.5 3 2.5-2L20 16.5" /></>),
  reports: icon(<path d="M3 3v18h18M8 16v-5m5 5V6m5 10v-8" />),
  rewards: icon(<><rect x="4" y="9" width="16" height="11" rx="1" /><path d="M12 9v11M3 9h18M12 9c-2-4-6-3-5 0M12 9c2-4 6-3 5 0" /></>),
  analysis: icon(<path d="M3.500 17.500 9 11.500l4 3.500 7.500-8.500M15.500 6.500h5v5" />),
};

/**
 * One icon per rail section (2026-12-21, owner: 메뉴를 codex 시안 8개로), keyed by EVENT_MENU_GROUPS id. The page icons above
 * still serve the search results, where a page is listed on its own.
 */
export const SECTION_ICONS: Record<string, MenuIcon> = {
  home: icon(<path d="M4 11.250 12 4.500l8 6.750V20H14.500v-5.500h-5V20H4z" />),
  participants: icon(<><circle cx="9" cy="8" r="3" /><path d="M3 20.250c0-3.150 2.700-5.250 6-5.250s6 2.100 6 5.250M16 5.500a3 3 0 0 1 0 5.800M18 20.250c0-2.400-1-4.200-3-5" /></>),
  messages: icon(<path d="M4.500 5.500h11v8h-6l-3.500 3v-3h-1.500zM18 9.500h1.500v9.500l-3-2.500H10" />),
  // 문으로 들어가는 화살표: 입장·퇴장은 2026-12-28부터 따로 있는 메뉴다.
  entry: icon(<path d="M13.500 4.500H19v15h-5.500M4.500 12H14M10.500 8.500 14 12l-3.500 3.500" />),
  live: icon(<><circle cx="12" cy="12" r="1.800" /><path d="M8.300 8.300a5.200 5.200 0 0 0 0 7.400M15.700 8.300a5.200 5.200 0 0 1 0 7.400M5.500 5.500a9 9 0 0 0 0 13M18.500 5.500a9 9 0 0 1 0 13" /></>),
  booths: icon(<path d="M4 9.500 5.500 4.500h13L20 9.500M4 9.500v1.500a2.700 2.700 0 0 0 5.300 0 2.700 2.700 0 0 0 5.400 0 2.700 2.700 0 0 0 5.300 0V9.500M5.500 13.500V20h13v-6.500M10 20v-4.500h4V20" />),
  report: icon(<><rect x="3.750" y="5" width="16.500" height="14" rx="2" /><circle cx="9" cy="10" r="1.500" /><path d="m4 17 5-4.500 3.500 3 2.500-2L20 16.500" /></>),
  settings: icon(<><circle cx="12" cy="12" r="3" /><path d="M12 3.500v2.200M12 18.300v2.200M3.500 12h2.200M18.300 12h2.200M6 6l1.600 1.600M16.400 16.400 18 18M6 18l1.600-1.600M16.400 7.600 18 6" /></>),
};
