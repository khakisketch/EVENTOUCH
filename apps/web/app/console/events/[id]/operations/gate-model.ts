// 출입구의 순수 모델: 행사에서 출입구를 읽고, 답한 것을 서버가 받는 명령으로 바꾼다. 서버·화면을 부르지 않는다.
// 서버와 저장 자료에서는 「desk」라고 부른다. 규칙은 server/commands/operations.js(updateDesk · setDeskOpen · deleteDesks)에 있다.

import { cancelledParticipantIds, deskBoardStats, processedAgo, type DeskTally } from "../../../../../lib/desk-board";
import { basicsSavePayload, readBasics, type Basics } from "../../../../../lib/event-basics-payload";

type Loose = Record<string, unknown>;
export type Call = { command: string; payload: Loose };
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const rows = (value: unknown): Loose[] => (Array.isArray(value) ? value : []).filter((item): item is Loose => typeof item === "object" && item !== null && !Array.isArray(item));

export const NAME_MAX = 60;
export type GateAction = "IN" | "OUT";
export type GateMode = "desk" | "tablet" | "kiosk";
/** 받는 기기. 큰 터치 화면도 직원이 함께 본다: 무인 셀프 체크인은 지원하지 않는다. */
export const MODES: ReadonlyArray<{ mode: GateMode; title: string; note: string }> = [
  { mode: "desk", title: "노트북·PC", note: "직원이 QR 스캐너나 카메라로 찍습니다" },
  { mode: "tablet", title: "태블릿", note: "참가자가 태블릿 앞 카메라에 QR을 보입니다" },
  { mode: "kiosk", title: "큰 터치 화면", note: "글자와 버튼이 크게 나옵니다. 직원이 옆에서 함께 봅니다" },
];

export type GateAnswers = { name: string; action: GateAction | null; mode: GateMode | null; nametag: boolean };
export type Gate = GateAnswers & {
  id: string; open: boolean;
  /** 저장된 값 그대로. 서버가 그사이 바뀌었는지 맞춰 본다(오래된 행사는 이름·방향이 비어 있을 수 있다). */
  stored: { name: string | null; action: string | null; mode: string; open: boolean };
};
export const newGate = (): GateAnswers => ({ name: "", action: null, mode: "desk", nametag: true });

export function gatesOf(workspace: Loose): Gate[] {
  return rows(workspace.desks).filter((desk) => text(desk.id) && !desk.deletedAt).map((desk) => {
    const stored = { name: typeof desk.name === "string" ? desk.name : null, action: typeof desk.action === "string" ? desk.action : null, mode: text(desk.mode) || "desk", open: desk.open !== false };
    return {
      id: text(desk.id), stored, open: stored.open, nametag: desk.nametag !== false, name: (stored.name ?? "").trim(),
      action: stored.action === "IN" || stored.action === "OUT" ? stored.action : null, mode: MODES.find((one) => one.mode === stored.mode)?.mode ?? null,
    };
  });
}
/** 아직 정하지 않은 것. 셋이 다 있어야 받을 수 있다. */
export const missingAnswer = (gate: GateAnswers): "name" | "action" | "mode" | null => (!gate.name ? "name" : !gate.action ? "action" : !gate.mode ? "mode" : null);

export type GateFacts = {
  stage: string; gates: Gate[]; basics: Basics;
  /** 예전에 지정해 둔 담당자(새로 지정하지 않고 해제만 한다). */ keepers: Record<string, Array<{ id: string; accountId: string }>>;
  /** 출입구마다 받은 사람 수. 출입 기록을 읽지 못하면 null. */ tallies: Record<string, DeskTally> | null;
  /** 도착을 알리고 명찰을 기다리는 사람 수. */ waiting: Record<string, number>;
};
export function gateFactsOf(event: Loose, workspace: Loose): GateFacts {
  const gates = gatesOf(workspace);
  const keepers: GateFacts["keepers"] = {};
  for (const item of rows(workspace.assignments)) {
    if (item.type === "DESK" && text(item.id) && text(item.accountId)) (keepers[text(item.targetId)] ??= []).push({ id: text(item.id), accountId: text(item.accountId) });
  }
  const waiting: GateFacts["waiting"] = {};
  for (const item of rows(workspace.arrivals)) {
    if (!item.handedAt && !item.cancelledAt) waiting[text(item.deskId)] = (waiting[text(item.deskId)] ?? 0) + 1;
  }
  const stats = deskBoardStats(workspace.checks, workspace.checksAvailable !== false, gates, cancelledParticipantIds(workspace.participants));
  return { stage: text(event.stage).toUpperCase(), gates, basics: readBasics(event, workspace), keepers, tallies: stats.available ? stats.byDesk : null, waiting };
}
export const eventOver = (stage: string): boolean => stage === "ENDED" || stage === "ARCHIVED";

export const gateName = (gate: { name: string }): string => gate.name || "이름 없는 출입구";
export const actionWord = (action: GateAction | null): string => (action === "OUT" ? "퇴장" : "입장");
export const modeWord = (mode: GateMode | null): string => MODES.find((one) => one.mode === mode)?.title ?? "정해 주세요";
/** 목록 한 줄: 「입장 52명 · 마지막 3분 전 · 명찰 인쇄 · 태블릿 · 담당 김도윤」. */
export function gateNote(gate: Gate, facts: GateFacts, names: ReadonlyMap<string, string>, now: number): string {
  const tally = facts.stage === "LIVE" || eventOver(facts.stage) ? facts.tallies?.[gate.id] : undefined;
  const ago = facts.stage === "LIVE" && tally ? processedAgo(tally.lastAt, now) : null;
  return [
    gate.action ? `${actionWord(gate.action)}${tally ? ` ${tally.count}명` : ""}` : "", ago ? `마지막 ${ago}` : "",
    gate.action === "IN" ? (gate.nametag ? "명찰 인쇄" : "명찰 없음") : "", gate.mode && gate.mode !== "desk" ? modeWord(gate.mode) : "", keeperWords(gate, facts, names),
  ].filter(Boolean).join(" · ");
}
export const keeperNames = (gate: Gate, facts: GateFacts, names: ReadonlyMap<string, string>): Array<{ id: string; name: string }> =>
  (facts.keepers[gate.id] ?? []).map((keeper) => ({ id: keeper.id, name: names.get(keeper.accountId) ?? "이름을 알 수 없는 계정" }));
const keeperWords = (gate: Gate, facts: GateFacts, names: ReadonlyMap<string, string>): string => {
  const list = keeperNames(gate, facts, names);
  return list.length ? `담당 ${list.map((keeper) => keeper.name).join(", ")}` : "";
};
const NEEDS = { name: "이름을 정해야 받을 수 있습니다.", action: "입장인지 퇴장인지 정해야 받을 수 있습니다.", mode: "받을 기기를 정해야 받을 수 있습니다." };
export const gateProblem = (gate: Gate): string => { const missing = missingAnswer(gate); return missing ? NEEDS[missing] : ""; };
/** 이 출입구들이 없어지면 입장을 받는 곳이 하나도 남지 않는다(행사 진행 중일 때만 알린다). */
export const lastEntries = (facts: GateFacts, ids: readonly string[]): boolean => {
  const taking = facts.gates.filter((gate) => gate.open && gate.action === "IN");
  return facts.stage === "LIVE" && taking.length > 0 && taking.every((gate) => ids.includes(gate.id));
};
/** 지우기 전에 알릴 것. */
export const removeNotes = (facts: GateFacts, ids: readonly string[]): string[] => {
  const waiting = ids.reduce((sum, id) => sum + (facts.waiting[id] ?? 0), 0);
  return [
    lastEntries(facts, ids) ? "입장을 받는 출입구가 하나도 남지 않습니다." : "",
    waiting ? `도착을 알리고 기다리는 ${waiting}명의 도착 표시가 취소됩니다.` : "",
    ids.some((id) => facts.keepers[id]?.length) ? "담당으로 지정해 둔 사람도 함께 풀립니다." : "",
  ].filter(Boolean);
};

/** 새로 만들거나(gate 없음) 고친다. 입장과 퇴장을 바꾸면 서버가 받기를 멈춘다. */
export function saveGateCall(gate: Gate | null, answers: GateAnswers, open = true): Call {
  return {
    command: "desk.save",
    payload: {
      name: answers.name, action: answers.action, mode: answers.mode, nametag: answers.nametag, open: gate ? gate.open : open,
      ...(gate ? { id: gate.id, expectedDesk: gate.stored } : {}), ...(gate && gate.stored.action !== answers.action ? { confirmDirectionChange: true } : {}),
    },
  };
}
export const openGateCall = (gate: Gate, open: boolean): Call => ({ command: "desk.set-open", payload: { id: gate.id, open, expectedOpen: gate.open, expectedDesk: gate.stored } });
/** 멈춘 입장을 다시 받는다. 이름이나 기기가 비어 있는 오래된 출입구는 채운 뒤에 연다. */
export function reopenCalls(gate: Gate): Call[] {
  if (!missingAnswer(gate)) return [openGateCall(gate, true)];
  const answers = { ...gate, name: gate.name || "입장", action: gate.action ?? "IN", mode: gate.mode ?? "desk" };
  return [saveGateCall(gate, answers), openGateCall({ ...gate, stored: { name: answers.name, action: answers.action, mode: answers.mode, open: false } }, true)];
}
export const removeGatesCall = (gates: readonly Gate[]): Call => ({ command: "desk.delete", payload: { ids: gates.map((gate) => gate.id), expectedDesks: gates.map((gate) => ({ id: gate.id, ...gate.stored })) } });
export const releaseCall = (assignmentId: string): Call => ({ command: "staff.unassign", payload: { id: assignmentId } });
export const reentryCall = (facts: GateFacts, on: boolean): Call => ({ command: "event.basics.save", payload: basicsSavePayload({ ...facts.basics, allowReentry: on }, facts.basics, Number(facts.basics.capacity) || 0) });
