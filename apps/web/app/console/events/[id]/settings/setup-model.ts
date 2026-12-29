// 행사 설정의 순수 모델: 저장된 값을 줄마다 보일 말로 바꾸고, 하나씩 묻는 창이 서버에 보낼 것을 만든다. 서버·화면을 부르지 않는다.
// 일정과 행사장 정보에는 예전 화면이 남긴 「고쳐 두고 아직 안 보인 글」(draft)이 있을 수 있다. 늘 가장 새 글을 보이고, 저장하면 바로 참가자에게 나간다.

import { normalizeVenue, venueDraftDiffers, type VenueFields } from "../../../../../lib/attendee-screen-status";
import { basicsSavePayload, type Basics } from "../../../../../lib/event-basics-payload";

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): Loose[] => (Array.isArray(value) ? value.map(record).filter((item): item is Loose => item !== null) : []);
const version = (value: Loose): number => (Number.isSafeInteger(value.version) && Number(value.version) >= 0 ? Number(value.version) : 0);

export type Call = { command: string; payload: Loose };

// ---- 날짜와 시간 ----
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
/** 「12월 23일 (수)」. year를 주면 「2026년 12월 23일 (수)」. */
export function dayWords(date: string, year = false): string {
  const found = DAY.exec(date);
  if (!found) return "";
  const at = new Date(Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3])));
  if (at.getUTCMonth() !== Number(found[2]) - 1) return "";
  return `${year ? `${Number(found[1])}년 ` : ""}${Number(found[2])}월 ${Number(found[3])}일 (${WEEK[at.getUTCDay()]})`;
}
export const clockWords = (start: string, end: string): string => [start, end].filter(Boolean).join("–");
export function rangeProblem(start: string, end: string): string {
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return "시작과 끝나는 시간을 모두 적어 주세요.";
  return end <= start ? "끝나는 시간이 시작보다 늦어야 합니다." : "";
}

// ---- 행사 이름·날짜 ----
export type BasicsKey = "name" | "date" | "time" | "client" | "slug";
/** 줄표로 시작하는 주소는 서버가 참가자에게 열어 주지 않는다(server/public-events.js). */
export const SLUG = /^[a-z0-9][a-z0-9-]{0,49}$/;
/** 지금 적은 주소가 왜 안 되는지. 비어 있거나 괜찮으면 빈 말. */
export function slugProblem(slug: string): string {
  if (!slug || SLUG.test(slug)) return "";
  return slug.startsWith("-") ? "첫 글자는 영문 소문자나 숫자로 적어 주세요." : "영문 소문자와 숫자, 줄표(-)로만 적어 주세요.";
}
export function basicsCall(next: Basics, saved: Basics): Call {
  return { command: "event.basics.save", payload: basicsSavePayload(next, saved, Number(saved.capacity) || 0) };
}
const count = (source: unknown, key: string): number => { const value = record(source)?.[key]; return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0; };
/** 날짜를 바꿨지만 늘리지 않은 티켓이 있는지: 있으면 명단에서 바로 볼 수 있게 한다. */
export const ticketsToReview = (data: Loose): boolean => count(data.ticketImpact, "review") > 0;
/** 날짜를 바꾼 뒤 함께 바뀐 것을 사람 말로. 없으면 빈 배열. */
export function dateFollowLines(data: Loose): string[] {
  const [programs, extended, review, moved, cancelled] = [count(data.programFollow, "moved"), count(data.ticketImpact, "extended"), count(data.ticketImpact, "review"), count(data.scheduleFollow, "moved"), count(data.scheduleFollow, "cancelled")];
  return [
    programs ? `일정 ${programs}개를 새 날짜로 옮겼습니다.` : "",
    extended ? `참가자 티켓 ${extended}장의 쓸 수 있는 날을 새 날짜까지 늘렸습니다.` : "",
    review ? `취소됐거나 이미 끝난 티켓 ${review}장은 늘리지 않았습니다. 참가자 명단에서 확인하세요.` : "",
    moved ? `문자·알림톡 예약 ${moved}건을 새 날짜에 맞춰 옮겼습니다.` : "",
    cancelled ? `예약 ${cancelled}건은 새 시각이 이미 지나서 취소했습니다.` : "",
  ].filter(Boolean);
}

// ---- 일정 ----
export type FileRef = { fileId: string; name: string };
export type ScheduleItem = {
  id: string; title: string; date: string; start: string; end: string; place: string; description: string;
  attachment: FileRef | null; image: (FileRef & { alt: string }) | null; version: number;
  published: boolean; /** 고쳐 두고 참가자에게 아직 안 보인 글이 있다. */ waiting: boolean;
};
const fileRef = (value: unknown): FileRef | null => { const item = record(value); return item && text(item.fileId) ? { fileId: text(item.fileId), name: text(item.name) } : null; };
function scheduleWords(source: Loose) {
  const image = fileRef(source.image);
  return {
    title: text(source.title), date: text(source.date), start: text(source.start), end: text(source.end), place: text(source.place), description: text(source.description),
    attachment: fileRef(source.attachment), image: image ? { ...image, alt: text(record(source.image)?.alt) } : null,
  };
}
export const byTime = (a: { date: string; start: string; title: string }, b: { date: string; start: string; title: string }): number => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`) || a.title.localeCompare(b.title, "ko");
export function parseSchedule(workspace: Loose): ScheduleItem[] {
  return list(workspace.program).flatMap((item) => {
    if (!text(item.id)) return [];
    const live = scheduleWords(item);
    const draft = record(item.draft);
    const newest = draft ? scheduleWords({ ...item, ...draft }) : live;
    const published = item.published === true;
    return [{ id: text(item.id), ...newest, version: version(item), published, waiting: published && JSON.stringify(newest) !== JSON.stringify(live) }];
  }).sort(byTime);
}
export type ScheduleWords = Pick<ScheduleItem, "title" | "date" | "start" | "end" | "place" | "description" | "attachment" | "image">;
/** 새 일정은 바로 참가자에게 보인다. */
export function addCall(words: Pick<ScheduleWords, "title" | "date" | "start" | "end" | "place">): Call {
  return { command: "program.save", payload: { title: words.title.trim(), date: words.date, start: words.start, end: words.end, place: words.place.trim(), description: "", published: true } };
}
/** 고친 일정. 서버가 글 칸을 통째로 바꾸므로 늘 모두 보내고, 파일은 바뀌었거나 안 보인 글이 있을 때만 보낸다. */
export function editCall(item: ScheduleItem, next: ScheduleWords): Call {
  const file = (key: "attachment" | "image") => item.waiting || (next[key]?.fileId ?? "") !== (item[key]?.fileId ?? "");
  return {
    command: "program.save", payload: {
      id: item.id, title: next.title.trim(), date: next.date, start: next.start, end: next.end, place: next.place.trim(), description: next.description.trim(), published: true, expectedVersion: item.version,
      ...(file("attachment") ? { attachment: next.attachment ? { fileId: next.attachment.fileId } : null } : {}),
      ...(file("image") ? { image: next.image ? { fileId: next.image.fileId, alt: next.image.alt || `${next.title.trim()} 사진` } : null } : {}),
    },
  };
}
/** 전에 쓴 장소를 많이 쓴 차례로. */
export function usedPlaces(items: readonly ScheduleItem[], venueName: string): { place: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of items) { const place = item.place.trim(); if (place) counts.set(place, (counts.get(place) ?? 0) + 1); }
  const used = [...counts].map(([place, count]) => ({ place, count })).sort((a, b) => b.count - a.count).slice(0, 5);
  return used.length || !venueName.trim() ? used : [{ place: venueName.trim(), count: 0 }];
}
export type BulkLine = { line: number; raw: string; start: string; end: string; title: string; place: string };
/** 「09:00-10:00 제목 | 장소」를 한 줄에 하나씩. */
export function parseBulk(raw: string): { items: BulkLine[]; problems: string[] } {
  const items: BulkLine[] = [];
  const problems: string[] = [];
  raw.split(/\r?\n/u).forEach((source, index) => {
    const line = source.trim();
    if (!line) return;
    const bad = (why: string) => { problems.push(`${index + 1}번째 줄: ${why}`); };
    const match = /^(\d{1,2}:\d{2})\s*[-~–]\s*(\d{1,2}:\d{2})\s+(.+)$/u.exec(line);
    if (!match) return bad("「09:00-10:00 제목 | 장소」처럼 적어 주세요.");
    const [start, end] = [match[1], match[2]].map((value) => value.replace(/^(\d):/u, "0$1:"));
    if ([start, end].some((value) => Number(value.slice(0, 2)) > 23 || Number(value.slice(3)) > 59)) return bad("시간이 올바르지 않습니다.");
    if (end <= start) return bad("끝나는 시간이 시작보다 늦어야 합니다.");
    const [title, place = ""] = match[3].split(/\s*(?:\||\t)\s*/u).map((part) => part.trim());
    if (!title) return bad("제목이 없습니다.");
    if (title.length > 100 || place.length > 160) return bad("제목이나 장소가 너무 깁니다.");
    items.push({ line: index + 1, raw: line, start, end, title, place });
  });
  return { items, problems };
}
/** 행사 전체 시간표 사진. */
export function timetableOf(workspace: Loose): (FileRef & { alt: string }) | null {
  const value = record(workspace.timetable);
  const image = fileRef(value?.image);
  return image ? { ...image, alt: text(value?.alt) } : null;
}
export function timetableCall(next: FileRef | null, now: (FileRef & { alt: string }) | null): Call {
  return { command: "timetable.save", payload: { timetable: next ? { image: { fileId: next.fileId }, alt: "행사 시간표 사진" } : null, expected: { fileId: now?.fileId ?? "", alt: now?.alt ?? "" } } };
}

// ---- 행사장 정보 ----
export type Venue = VenueFields & { version: number; waiting: boolean; /** 안내도를 바꿀 때 서버가 견주는 지금 값. */ liveMap: VenueFields["map"] };
export type VenueKey = "name" | "address" | "directions" | "contact" | "description" | "map";
export function venueOf(workspace: Loose): Venue {
  const item = record(workspace.venue) ?? {};
  const draft = record(item.draft);
  return { ...normalizeVenue(draft ? { ...item, ...draft } : item), version: version(item), waiting: venueDraftDiffers(item), liveMap: normalizeVenue(item).map };
}
export function venueCall(now: Venue, next: VenueFields): Call {
  const moved = now.waiting || (next.map?.image.fileId ?? "") !== (now.map?.image.fileId ?? "");
  return {
    command: "venue.save", payload: {
      name: next.name.trim(), address: next.address.trim(), directions: next.directions.trim(), contact: next.contact.trim(), description: next.description.trim(), expectedVersion: now.version,
      ...(moved ? { map: next.map ? { image: { fileId: next.map.image.fileId }, alt: next.map.alt || "행사장 안내도" } : null, expectedMap: { fileId: now.liveMap?.image.fileId ?? "", alt: now.liveMap?.alt ?? "" } } : {}),
    },
  };
}

// ---- 다섯 줄에 적을 말 ----
export function basicsNote(event: Loose): string {
  return [text(event.name), [dayWords(text(event.date)), clockWords(text(event.start), text(event.end))].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
}
export function scheduleNote(items: readonly ScheduleItem[]): string {
  const first = items[0];
  return first ? `${items.length}개 · 첫 일정 ${first.start} ${first.title}` : "아직 없습니다";
}
export const venueNote = (venue: VenueFields): string => venue.name.trim() || venue.address.trim() || "아직 없습니다";
/** 화면 꾸미기의 「자세한 설정」에서 휴대폰에 안 보이게 해 둔 것. 고쳐도 휴대폰에 안 나오는 까닭을 그 줄에 적는다. */
export function hiddenOnPhone(workspace: Loose): { date: boolean; schedule: boolean; venue: boolean } {
  const page = record(record(workspace.pageExperience)?.published);
  return { date: page?.showSchedule === false, schedule: page?.showPrograms === false, venue: page?.showVenue === false };
}
/** 줄에 다 보이지 않는 글의 앞부분. */
export function shortWords(value: string, max = 40): string {
  const plain = value.replace(/\s+/g, " ").trim();
  return Array.from(plain).length > max ? `${Array.from(plain).slice(0, max).join("")}…` : plain;
}
