// 행사 홈의 순수 모델: 입장 숫자, 지금 할 일, 하루 일정. 서버·화면을 부르지 않는다.
// 할 일은 지금 처리할 수 있는 것만 싣고, 저마다 바로 처리하는 자리로 간다(owner 2026-12-28: 홈에 상자를 덧붙이지 않는다).

import { attendanceNeedsReview, attendanceNotEntered } from "../../../../../lib/attendance-state.cjs";
import { cancellationNeedsReview } from "../../../../../lib/cancellation-state.cjs";
import { many } from "../../../../../lib/count-words";
import { messageNeedsAttention } from "../../../../../lib/message-attention";
import { countRewardAttention } from "../../../../../lib/reward-status";
import { clockWords, dayWords, type ScheduleItem } from "../settings/setup-model";
import { stageOf, type NextStage } from "./stage-model";

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);
const rows = (value: unknown): Loose[] => (Array.isArray(value) ? value : []).filter((item): item is Loose => record(item) !== null);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

// ---- 참가자 숫자 ----
export type HomePeople = {
  /** 취소하지 않은 신청. */ registered: number; approved: number; pending: number;
  /** 확정된 사람 가운데 한 번이라도 들어온 사람. */ entered: number; notEntered: number;
  waiting: number; /** 신청 상태를 읽지 못한 사람. */ unread: number; /** 취소 기록과 신청 상태가 다른 사람. */ mixed: number; /** 출입 기록이 서로 맞지 않는 사람. */ unclear: number;
};
/** 자료를 다 읽었는지. 읽지 못한 숫자를 0으로 보이지 않는다. */
export function readableOf(workspace: Loose): { people: boolean; checks: boolean; events: boolean } {
  const sources = record(workspace.reportSourceAvailability);
  const whole = (value: unknown) => Array.isArray(value) && rows(value).length === value.length;
  return {
    people: sources?.participants === true && whole(workspace.participants), checks: sources?.checks === true && whole(workspace.checks),
    events: record(workspace.archivePreconditions)?.modulesAvailable === true,
  };
}
export function peopleOf(workspace: Loose): HomePeople {
  const people = rows(workspace.participants).filter((person) => text(person.status).toUpperCase() !== "CANCELLED");
  const approved = people.filter((person) => person.status === "APPROVED");
  return {
    registered: people.length, approved: approved.length, pending: people.filter((person) => person.status === "PENDING").length,
    entered: approved.filter((person) => person.everIn === true).length, notEntered: approved.filter((person) => attendanceNotEntered(person)).length,
    waiting: people.filter((person) => person.status === "WAITLIST" && person.cancelled !== true && Boolean(person.id)).length,
    unread: people.filter((person) => !["APPROVED", "PENDING", "WAITLIST"].includes(text(person.status))).length,
    mixed: people.filter((person) => cancellationNeedsReview(person)).length, unclear: people.filter((person) => attendanceNeedsReview(person)).length,
  };
}

// ---- 날짜와 하루 일정 ----
export const localDay = (at: Date): string => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
function minutes(clock: string): number | null {
  const found = /^(\d{2}):(\d{2})$/.exec(clock);
  return found ? Number(found[1]) * 60 + Number(found[2]) : null;
}
/** 「2026년 12월 23일 (수) · 09:00–18:00 · 모아 컨벤션홀」 */
export function homeLine(event: Loose, workspace: Loose): string {
  return [dayWords(text(event.date), true) || "날짜를 정하지 않았습니다", clockWords(text(event.start), text(event.end)), text(record(workspace.venue)?.name) || text(event.venue)].filter(Boolean).join(" · ");
}

export type DayRow = { id: string; time: string; title: string; place: string; state: "past" | "now" | "next" };
export const DAY_STATE: Record<DayRow["state"], string> = { past: "끝남", now: "진행 중", next: "예정" };
const DAY_ROWS = 6;
/** 오늘 일정. 오늘 것이 없으면 다가오는 날, 그것도 없으면 마지막 날. 길면 지금 있는 자리부터 보인다. */
export function dayOf(items: readonly ScheduleItem[], at: Date): { title: string; rows: DayRow[]; total: number } | null {
  const days = [...new Set(items.map((item) => item.date).filter((date) => DAY.test(date)))].sort();
  if (!days.length) return null;
  const today = localDay(at);
  const day = days.find((date) => date >= today) ?? days[days.length - 1];
  const clock = at.getHours() * 60 + at.getMinutes();
  const list = items.filter((item) => item.date === day).map((item): DayRow => {
    const start = minutes(item.start);
    const end = minutes(item.end);
    // 끝나는 시간을 적지 않은 일정은 30분으로 본다.
    const until = start === null ? null : end !== null && end > start ? end : start + 30;
    const state = day < today ? "past" : day > today || start === null || until === null ? "next" : until <= clock ? "past" : start <= clock ? "now" : "next";
    return { id: item.id, time: item.start || "미정", title: item.title, place: item.place, state };
  });
  const ahead = list.findIndex((row) => row.state !== "past");
  const from = list.length > DAY_ROWS ? Math.min(Math.max(0, (ahead < 0 ? list.length : ahead) - 1), list.length - DAY_ROWS) : 0;
  return { title: day === today ? "오늘의 일정" : `${dayWords(day)} 일정`, rows: list.slice(from, from + DAY_ROWS), total: list.length };
}

// ---- 지금 할 일 ----
export type HomeTask = {
  key: "end" | "start" | "publish" | "people" | "mixed" | "pending" | "waiting" | "message" | "question" | "photo" | "post" | "reward" | "rewardCheck" | "unclear" | "report";
  title: string; note: string; count?: string;
  /** 갈 곳(행사 주소 뒤), 또는 그 자리에서 여는 단계 창. */ to: string | NextStage;
};
export const isStage = (to: string): to is NextStage => to === "READY" || to === "LIVE" || to === "ENDED";

function messageWork(workspace: Loose, boot: Loose, at: Date): { count: number; unsure: boolean } {
  const messages = rows(workspace.messages).filter((message) => text(message.id));
  const schedule = record(boot.messageSchedule);
  const blocked = new Set(rows(schedule?.blocked).map((item) => text(item.id)));
  const observed = Date.parse(text(schedule?.observedAt));
  const clock = Number.isFinite(observed) ? observed : at.getTime();
  const booked = messages.some((message) => message.status === "SCHEDULED" && message.simulate !== true);
  return { count: messages.filter((message) => messageNeedsAttention(message, clock, blocked.has(text(message.id)))).length, unsure: booked && (!Array.isArray(schedule?.blocked) || !record(boot.recipientReviewVersions)) };
}
/** 아직 보지 않은 질문(답도 없고 화면에 고르지도 않음)과 참가자가 고쳐 보낸 질문. */
function questionWork(workspace: Loose): { count: number; note: string; to: string } {
  const open = new Set(rows(workspace.modules).filter((module) => module.type === "qa" && module.status === "OPEN").map((module) => text(module.id)));
  const all = new Set(rows(workspace.modules).filter((module) => module.type === "qa").map((module) => text(module.id)));
  const waiting = rows(workspace.questions).filter((item) => (item.approved === true && record(item.pendingEdit) ? all.has(text(item.moduleId)) : open.has(text(item.moduleId)) && item.approved !== true && !text(item.answer).trim()));
  const from = [...new Set(waiting.map((item) => text(item.moduleId)))];
  const edited = waiting.filter((item) => item.approved === true).length;
  return { count: waiting.length, note: !edited ? "아직 답하지 않은 질문" : edited === waiting.length ? "참가자가 고친 질문" : "답하지 않았거나 참가자가 고친 질문", to: from.length === 1 ? `/live-board?item=${encodeURIComponent(`qa:${from[0]}`)}` : "/live-board" };
}
/** 마지막 행사일의 끝나는 시각. 정하지 않았으면 null. */
function endsAt(event: Loose, items: readonly ScheduleItem[]): { day: string; at: Date } | null {
  const day = [text(event.date), ...items.map((item) => item.date)].filter((date) => DAY.test(date)).sort().pop();
  const end = text(event.end);
  return day && minutes(end) !== null ? { day, at: new Date(`${day}T${end}:00`) } : null;
}

export function homeTasks({ event, workspace, boot, items, people, at, canMove }: {
  event: Loose; workspace: Loose; boot: Loose; items: readonly ScheduleItem[]; /** 참가자 자료를 읽지 못했으면 null. */ people: HomePeople | null; at: Date; /** 이 계정이 단계를 넘길 수 있는지. */ canMove: boolean;
}): HomeTask[] {
  const stage = stageOf(event.stage);
  if (!stage || stage === "ARCHIVED") return [];
  const today = localDay(at);
  const date = text(event.date);
  const before = stage === "DRAFT" || stage === "READY";
  const live = stage === "LIVE";
  const over = live ? endsAt(event, items) : null;
  const capacity = Number(event.capacity ?? 0);
  // 남은 자리. null = 정원 없음, undefined = 정원이나 누군가의 신청 상태를 읽지 못해 알 수 없음(자리가 있다고 말하지 않는다).
  const room = !Number.isSafeInteger(capacity) || capacity < 0 || !people || people.unread ? undefined : capacity ? Math.max(0, capacity - people.approved) : null;
  const message = messageWork(workspace, boot, at);
  const question = questionWork(workspace);
  const photos = rows(workspace.photos).filter((photo) => photo.status === "PENDING").length;
  const posts = rows(workspace.posts).filter((post) => post.status === "PENDING").length;
  const reward = countRewardAttention(workspace);
  const list: Array<HomeTask | false | null> = [
    canMove && over !== null && over.at < at && { key: "end", title: "행사 마감", note: over.day === today ? `${text(event.end)}에 끝난 행사입니다` : `${dayWords(over.day)}에 끝난 행사입니다`, to: "ENDED" },
    canMove && stage === "READY" && DAY.test(date) && date <= today && { key: "start", title: "행사 시작", note: date === today ? `오늘 ${text(event.start) ? `${text(event.start)}에 ` : ""}시작하는 행사입니다` : `${dayWords(date)} 행사입니다. 아직 시작하지 않았습니다`, to: "LIVE" },
    canMove && stage === "DRAFT" && people !== null && people.registered > 0 && { key: "publish", title: "참가자에게 공개", note: "아직 참가자가 행사 페이지를 볼 수 없습니다", to: "READY" },
    before && people !== null && people.registered === 0 && workspace.registrationOpen !== true && { key: "people", title: "참가자 받기", note: "아직 신청을 받지 않고 있습니다", to: "/form" },
    people !== null && people.mixed > 0 && stage !== "ENDED" && { key: "mixed", title: "취소 기록 확인", note: "취소했는데 신청 상태가 그대로입니다", count: many(people.mixed, "명"), to: "/participants?ticket=review" },
    people !== null && people.pending > 0 && stage !== "ENDED" && { key: "pending", title: "승인 대기", note: "확정 전 신청", count: many(people.pending, "명"), to: "/participants?status=PENDING" },
    people !== null && people.waiting > 0 && stage !== "ENDED" && room !== 0 && { key: "waiting", title: "대기 명단", note: room === undefined ? "남은 자리를 확인할 수 없습니다" : room === null ? "정원 제한이 없어 확정할 수 있습니다" : `자리가 ${room}개 남았습니다`, count: many(people.waiting, "명"), to: "/participants?status=WAITLIST" },
    (message.count > 0 || message.unsure) && {
      key: "message", title: "문자 확인", note: message.unsure ? "예약한 문자의 상태를 다 읽지 못했습니다" : "보내지 못했거나 시간이 지난 문자", ...(message.count ? { count: many(message.count, "건") } : {}),
      to: message.unsure ? "/messages" : "/messages?attention=1",
    },
    question.count > 0 && { key: "question", title: "Q&A 확인", note: question.note, count: many(question.count, "개"), to: question.to },
    photos > 0 && { key: "photo", title: "참가자 사진 확인", note: "공개하기 전", count: `${photos}장`, to: "/programs/photo" },
    posts > 0 && { key: "post", title: "게시글 확인", note: "공개하기 전", count: `${posts}개`, to: "/programs/board" },
    live && reward !== null && reward.waiting > 0 && { key: "reward", title: "경품 지급 대기", note: "수령 대기", count: many(reward.waiting, "건"), to: "/rewards" },
    reward !== null && reward.attention > 0 && { key: "rewardCheck", title: "경품 확인", note: "받을 사람을 먼저 확인해야 합니다", count: `${reward.attention}건`, to: "/rewards" },
    people !== null && people.unclear > 0 && { key: "unclear", title: "출입 기록 확인", note: "입장·퇴장 기록이 서로 맞지 않습니다", count: many(people.unclear, "명"), to: "/participants?attendance=REVIEW" },
    stage === "ENDED" && rows(workspace.reports).length === 0 && { key: "report", title: "결과 보고서 만들기", note: "아직 만들지 않았습니다", to: "/reports" },
  ];
  return list.filter((task): task is HomeTask => Boolean(task));
}
