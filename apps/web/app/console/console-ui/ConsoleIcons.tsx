// Shared console action icons: one authored stroke family for the recurring
// operator actions (menu, copy, jump, edit, add/remove/clear). 24-grid,
// currentColor stroke, round caps — the same voice as the rail nav icons.
// Decorative SVGs are hidden from assistive technology. Actions either pair
// an icon with visible Korean text or provide a specific accessible name
// when surrounding context makes an icon-only control appropriate.

type IconProps = {
  className?: string;
};

function baseClass(className?: string): string {
  return ["action-icon", className].filter(Boolean).join(" ");
}

export function SearchIcon() {
  return (
    <svg className={baseClass()} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.4 15.4 4.6 4.6" />
    </svg>
  );
}

export function BarsIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path className="bar-top" d="M4 7.5h16" />
      <path className="bar-mid" d="M4 12h16" />
      <path className="bar-bot" d="M4 16.5h16" />
    </svg>
  );
}

export function CopyIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
}

export function ExternalLinkIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M14 4h6v6" />
      <path d="M20 4l-9 9" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </svg>
  );
}

export function CheckIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function ArrowDownIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M12 4.5v15m0 0l-5.5-5.5M12 19.5l5.5-5.5" />
    </svg>
  );
}

export function ArrowUpIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M12 19.5v-15m0 0L6.5 10M12 4.5l5.5 5.5" />
    </svg>
  );
}

export function PencilIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M14.5 5.5l4 4L8 20H4v-4L14.5 5.5z" />
      <path d="M12.5 7.5l4 4" />
    </svg>
  );
}

export function PlusIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function MinusIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M5 12h14" />
    </svg>
  );
}

export function XIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function ListIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M4 6.5h2M4 12h2M4 17.5h2M9 6.5h11M9 12h11M9 17.5h11" />
    </svg>
  );
}

export function RefreshIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M20 5v5h-5M20 10a8 8 0 1 0 .2 4" />
    </svg>
  );
}

export function ArrowRightIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </svg>
  );
}

export function ChevronRightIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function MoreIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="5" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="19" cy="12" r="1" fill="currentColor" />
    </svg>
  );
}

export function BackIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M14.5 5.5L8 12l6.5 6.5" />
    </svg>
  );
}

export function DownloadIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M12 4v11m0 0l-4-4m4 4l4-4" />
      <path d="M5 20h14" />
    </svg>
  );
}

export function ImageIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <circle cx="8.5" cy="10" r="1.6" />
      <path d="m4 17.5 5-4.5 3.5 3 3-2.5 4.5 4" />
    </svg>
  );
}

/** 가지고 있는 PPT·그림 파일. */
export function SlideFileIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="3" y="4" width="18" height="12" rx="1.5" />
      <path d="M12 16v4M8 20h8M12 13V8M9.5 10 12 7.5l2.5 2.5" />
    </svg>
  );
}

/** 빈 슬라이드 하나 더. */
export function SlidePlusIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="M12 9v6M9 12h6" />
    </svg>
  );
}

/** 지금 것 다음에. */
export function PlaceAfterIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="4" y="4" width="16" height="6" rx="1.2" />
      <rect x="4" y="14" width="16" height="6" rx="1.2" strokeDasharray="2.5 2.5" />
    </svg>
  );
}

/** 지금 것과 맞바꾸기. */
export function SwapIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M4 9h13l-3-3M20 15H7l3 3" />
    </svg>
  );
}

export function UploadIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M12 20V9m0 0l-4 4m4-4l4 4" />
      <path d="M5 20h14" />
    </svg>
  );
}

export function DocumentIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </svg>
  );
}

export function SheetIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4M8 13h2M14 13h2M8 17h2M14 17h2" />
    </svg>
  );
}

export function LinkIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export function BangIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M12 6v8" />
      <path d="M12 18v.5" />
    </svg>
  );
}

/** 동그라미가 있는 안내 표시. InfoIcon은 동그란 배지 안에 넣는 것이라 동그라미가 없다. */
export function InfoRoundIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <path d="M12 7.8v.4" />
    </svg>
  );
}

export function InfoIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M12 11v6" />
      <path d="M12 7v.5" />
    </svg>
  );
}

/** A speech bubble holding a question mark: guest questions (Q&A), not the "i" of general information. */
export function QuestionIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8l-4.500 3.500V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z" />
      <path d="M10.200 9.200a1.800 1.800 0 1 1 2.800 1.500c-.7.4-1 .8-1 1.400" />
      <path d="M12 14v.1" />
    </svg>
  );
}

export function KeyIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
    </svg>
  );
}

export function GiftIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="4" y="9" width="16" height="11" rx="1" />
      <path d="M12 9v11M3 9h18M12 9c-2-4-6-3-5 0M12 9c2-4 6-3 5 0" />
    </svg>
  );
}

export function ClockIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l3 2" />
    </svg>
  );
}

export function FilterIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M4 7h10m4 0h2M4 17h2m4 0h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </svg>
  );
}

export function UsersIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 19c.5-3.3 2.8-5 5.5-5s5 1.7 5.5 5" />
      <path d="M15.5 5.600a3 3 0 0 1 0 5.800M17.5 14.300c1.7.6 2.800 2.200 3 4.700" />
    </svg>
  );
}

export function PersonIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="12" cy="8" r="3.6" />
      <path d="M5 20c.6-3.600 3.400-5.600 7-5.600s6.400 2 7 5.600" />
    </svg>
  );
}

export function BuildingIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 10h5a1 1 0 0 1 1 1v10M2.500 21h19M8 8h2M8 12h2M8 16h2" />
    </svg>
  );
}

export function UserPlusIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="10" cy="8" r="3.4" />
      <path d="M4 19.5c.5-3.500 3-5.500 6-5.500s5.500 2 6 5.500" />
      <path d="M18.5 7v5M16 9.5h5" />
    </svg>
  );
}

export function MessageIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8l-4.500 3.500V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z" />
    </svg>
  );
}

export function TicketIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M4 8.500A1.5 1.5 0 0 1 5.5 7h13A1.5 1.5 0 0 1 20 8.500V10a2 2 0 0 0 0 4v1.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 15.5V14a2 2 0 0 0 0-4z" />
      <path d="M14 7v2m0 3v0m0 3v2" />
    </svg>
  );
}

export function MegaphoneIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" />
      <path d="M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14" />
      <path d="M8 6v8" />
    </svg>
  );
}

export function MonitorIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8" />
      <path d="M12 16v4" />
    </svg>
  );
}

/** The collapse control of the top bar: a window with its side panel (codex mockup 2026-12-21). */
export function SidePanelIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="3.500" y="4.500" width="17" height="15" rx="2.500" />
      <path d="M9.500 4.500v15" />
    </svg>
  );
}

/** A dot with two arcs each side: the "진행 중" (on air) chip. */
export function BroadcastIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="1.800" />
      <path d="M8.600 8.600a4.800 4.800 0 0 0 0 6.800M15.400 8.600a4.800 4.800 0 0 1 0 6.800M5.800 5.800a8.800 8.800 0 0 0 0 12.400M18.200 5.800a8.800 8.800 0 0 1 0 12.400" />
    </svg>
  );
}

/** A circle holding a question mark: 도움말. */
export function HelpCircleIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="8.500" />
      <path d="M9.800 9.600a2.300 2.300 0 1 1 3.400 2c-.8.500-1.200 1-1.200 1.800M12 16.600v.1" />
    </svg>
  );
}

/** A phone: the participant page. */
export function PhoneIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="7" y="3" width="10" height="18" rx="2.200" />
      <path d="M11 18h2" />
    </svg>
  );
}

/** The EVENTOUCH mark: three slanted bars, the rail logo (codex mockup). */
export function BrandMarkIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 32 24">
      <path d="M9 1h22l-3.400 6H5.600z" fill="currentColor" stroke="none" />
      <path d="M4 9h22l-3.400 6H.6z" fill="currentColor" stroke="none" opacity=".85" />
      <path d="M0 17h18l-3.400 6H-3.400z" fill="currentColor" stroke="none" opacity=".7" transform="translate(4 0)" />
    </svg>
  );
}

/** A counter-clockwise arrow around a clock hand: 발송 내역 / 전체 기록. */
export function HistoryIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M4 12a8 8 0 1 0 2.600-5.900M4 4.500V9h4.500" />
      <path d="M12 8v4.200l2.800 1.800" />
    </svg>
  );
}

export function PinwheelIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M21.5 12a4.75 4.75 0 0 1-9.5 0 4.75 4.75 0 0 0-9.5 0" />
      <path d="M12 2.5a4.75 4.75 0 0 1 0 9.5 4.75 4.75 0 0 0 0 9.5" />
    </svg>
  );
}

export function ChartIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M3.5 3.5v15a2 2 0 0 0 2 2h15" />
      <path d="M8.5 16.5v-3" />
      <path d="M13 16.5v-11" />
      <path d="M17.5 16.5v-7" />
    </svg>
  );
}

export function StarIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" />
    </svg>
  );
}

export function SlideIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M2.5 3.5h19" />
      <path d="M20.5 3.5v10.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V3.5" />
      <path d="m7.5 20.5 4.5-4.5 4.5 4.5" />
    </svg>
  );
}

export function SendIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z" />
      <path d="m21.854 2.147-10.94 10.939" />
    </svg>
  );
}

export function CalendarClockIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5M16 2v4M8 2v4M3 10h5" />
      <circle cx="16" cy="16" r="6" />
      <path d="M17.5 17.5 16 16.3V14" />
    </svg>
  );
}

export function EnterIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="m10 17 5-5-5-5M15 12H3" />
      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
    </svg>
  );
}

export function PinIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

export function HeartIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
    </svg>
  );
}

export function QrIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="3" y="3" width="5" height="5" rx="1" />
      <rect x="16" y="3" width="5" height="5" rx="1" />
      <rect x="3" y="16" width="5" height="5" rx="1" />
      <path d="M21 16h-3a2 2 0 0 0-2 2v3M21 21v.01M12 7v3a2 2 0 0 1-2 2H7M3 12h.01M12 3h.01M12 16v.01M16 12h1M21 12v.01M12 21v-1" />
    </svg>
  );
}

export function TalkIcon({ className }: IconProps) {
  return (
    <svg className={baseClass(className)} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
    </svg>
  );
}
