// 사진 보고서 도구줄 아이콘: 24칸·currentColor 선·둥근 끝, 꾸밈용이라 보조기기에는 숨긴다(버튼에 글자가 함께 있다).
const common = { className: "action-icon", "aria-hidden": true, focusable: false, viewBox: "0 0 24 24" } as const;

export function TextToolIcon() {
  return <svg {...common}><path d="M5 6V4h14v2M12 4v16M9 20h6" /></svg>;
}
export function ImageToolIcon() {
  return <svg {...common}><rect x="4" y="5" width="16" height="14" rx="2" /><circle cx="9" cy="10" r="1.5" /><path d="M20 16l-5-5-8 8" /></svg>;
}
/** 사진 움직이기: 네 방향 화살표. */
export function MoveToolIcon() {
  return <svg {...common}><path d="M12 3v18M3 12h18M12 3L9.4 5.6M12 3l2.6 2.6M12 21l-2.6-2.6M12 21l2.6-2.6M3 12l2.6-2.6M3 12l2.6 2.6M21 12l-2.6-2.6M21 12l-2.6 2.6" /></svg>;
}
export function ShapeToolIcon() {
  return <svg {...common}><rect x="4" y="4" width="9" height="9" rx="1" /><circle cx="15.5" cy="15.5" r="4.5" /></svg>;
}
export function PaletteToolIcon() {
  return <svg {...common}><path d="M12 4a8 8 0 100 16c1.2 0 1.8-.8 1.4-1.8-.4-1 .2-2.2 1.4-2.2H17a3 3 0 003-3c0-4.4-3.6-9-8-9z" /><circle cx="8.5" cy="11" r="1" /><circle cx="12" cy="8" r="1" /><circle cx="15.5" cy="10" r="1" /></svg>;
}
export function UndoToolIcon() {
  return <svg {...common}><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></svg>;
}
export function RedoToolIcon() {
  return <svg {...common}><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 000 12h3" /></svg>;
}
export function ResetToolIcon() {
  return <svg {...common}><path d="M4 12a8 8 0 108-8H8" /><path d="M11 1L8 4l3 3" /></svg>;
}
export function ChevronLeftToolIcon() {
  return <svg {...common}><path d="M15 5l-7 7 7 7" /></svg>;
}
export function ChevronRightToolIcon() {
  return <svg {...common}><path d="M9 5l7 7-7 7" /></svg>;
}
