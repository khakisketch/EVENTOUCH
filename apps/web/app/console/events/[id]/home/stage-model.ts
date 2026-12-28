// 행사 단계의 순수 모델: 다음에 넘어갈 단계, 넘어가기 전에 알릴 것, 서버에 보낼 것. 서버·화면을 부르지 않는다.
// 단계는 스스로 바뀌지 않고 되돌릴 수 없다(server/commands/preparation.js transitionStage).

import { dayWords } from "../settings/setup-model";

type Loose = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const rows = (value: unknown): Loose[] => (Array.isArray(value) ? value : []).filter((item): item is Loose => typeof item === "object" && item !== null && !Array.isArray(item));

export type Stage = "DRAFT" | "READY" | "LIVE" | "ENDED" | "ARCHIVED";
const ORDER: readonly Stage[] = ["DRAFT", "READY", "LIVE", "ENDED", "ARCHIVED"];
export const STEPS: ReadonlyArray<{ stage: Stage; name: string }> = [
  { stage: "DRAFT", name: "기획" }, { stage: "READY", name: "준비" }, { stage: "LIVE", name: "진행" }, { stage: "ENDED", name: "종료" },
];
export function stageOf(value: unknown): Stage | null {
  const found = text(value).toUpperCase();
  return ORDER.find((stage) => stage === found) ?? null;
}
/** 행사 홈에서 누를 수 있는 다음 단계. 보관은 결과 보고서의 ⋯에서만 한다. */
export type NextStage = "READY" | "LIVE" | "ENDED";
export function nextStageOf(stage: Stage | null): NextStage | null {
  return stage === "DRAFT" ? "READY" : stage === "READY" ? "LIVE" : stage === "LIVE" ? "ENDED" : null;
}
export const reached = (stage: Stage | null, to: Stage): boolean => stage !== null && ORDER.indexOf(stage) >= ORDER.indexOf(to);

export type StageFacts = {
  stage: Stage | null; date: string;
  /** 신청서를 올려 두어 공개하면 바로 신청을 받는다. */ taking: boolean;
  approved: number; pending: number;
  /** 입장을 받는 출입구가 있는지. */ gateOpen: boolean; /** 멈춰 둔 입장 출입구. */ stopped: Array<{ id: string; name: string; action: string; mode: string }>;
};
export function stageFactsOf(event: Loose, workspace: Loose): StageFacts {
  const people = rows(workspace.participants).filter((person) => person.cancelled !== true);
  const gates = rows(workspace.desks).filter((desk) => text(desk.id) && !desk.deletedAt && text(desk.action).toUpperCase() === "IN");
  return {
    stage: stageOf(event.stage), date: text(event.date), taking: workspace.registrationOpen === true,
    approved: people.filter((person) => person.status === "APPROVED").length, pending: people.filter((person) => person.status === "PENDING").length,
    gateOpen: gates.some((desk) => desk.open !== false),
    stopped: gates.filter((desk) => desk.open === false).map((desk) => ({ id: text(desk.id), name: text(desk.name) || "입장", action: text(desk.action), mode: text(desk.mode) || "desk" })),
  };
}

/** 시작하기 전에 알릴 것. 막는 것은 없다. */
export function startNotes(facts: StageFacts, today: string): string[] {
  return [
    facts.date && facts.date !== today ? `행사일은 ${dayWords(facts.date)}입니다. 오늘이 아닙니다.` : "",
    !facts.approved ? "아직 참가 확정된 사람이 없습니다." : "",
    facts.pending ? `승인 대기 ${facts.pending}명은 확정해야 입장할 수 있습니다.` : "",
    facts.gateOpen ? "" : facts.stopped.length ? `멈춰 둔 「${facts.stopped[0].name}」에서 입장을 다시 받습니다.` : "입장을 받을 출입구 「입장」을 함께 만듭니다.",
  ].filter(Boolean);
}

export type Call = { command: string; payload: Loose };
/** 입장을 받게 한다: 받는 곳이 있으면 그대로, 멈춰 둔 곳이 있으면 다시 열고(고르지 않았으면 첫 곳), 하나도 없으면 「입장」을 만든다. */
export function gateCalls(facts: StageFacts, id = ""): Call[] {
  if (facts.gateOpen) return [];
  const gate = facts.stopped.find((desk) => desk.id === id) ?? facts.stopped[0];
  return [gate
    ? { command: "desk.set-open", payload: { id: gate.id, open: true, expectedOpen: false, expectedDesk: { name: gate.name, action: gate.action, mode: gate.mode, open: false } } }
    : { command: "desk.save", payload: { name: "입장", action: "IN", mode: "desk", open: true, nametag: true } }];
}
export const startCalls = (facts: StageFacts): Call[] => (reached(facts.stage, "LIVE") ? [] : [...gateCalls(facts), { command: "event.stage", payload: { stage: "LIVE" } }]);
export const publishCalls = (facts: StageFacts): Call[] => (reached(facts.stage, "READY") ? [] : [{ command: "event.stage", payload: { stage: "READY" } }]);
