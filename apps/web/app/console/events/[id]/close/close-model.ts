// 행사 마감의 순수 모델: 끝내기 전에 물어볼 것(승인 대기 → 열린 이벤트 → 만족도 평가 → 종료 → 보고서)과, 답에 맞는 명령을 고른다.
// 종료한 행사는 보관만 남는다. 참가 신청은 종료하면 서버가 받지 않으므로 따로 묻지 않고 함께 닫는다.
// (테스트가 이 파일을 그대로 불러오므로 실행 시점 import는 두지 않는다.)

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const rows = (value: unknown): Loose[] => (Array.isArray(value) ? value.map(record).filter((item): item is Loose => item !== null) : []);

export type Call = { command: string; payload: Loose };
export type OpenEvent = {
  key: string; title: string; kind: string;
  /** 끝난 뒤에도 답을 받을 만한 만족도 평가. 따로 묻는다. */ survey: boolean;
  /** 진행 중인 퀴즈: 끝내지 않으면 서버가 행사를 종료해 주지 않는다. */ running: boolean;
  /** 받은 답 수. */ received: number;
  calls: Call[];
};
export type CloseFacts = {
  name: string; stage: string;
  /** 확정을 기다리는 사람. */ pendingIds: string[];
  /** 정원에서 남은 자리. 제한이 없으면 null. */ room: number | null;
  /** 확정하면 안내 문자가 저절로 나간다. */ confirmText: boolean;
  registrationOpen: boolean;
  /** 참가자·이벤트·신청 기록 가운데 읽지 못한 것이 있다: 남은 일을 다 안다고 말하지 않는다. */ unreadable: boolean;
  events: OpenEvent[];
  /** 참가자가 할 일은 없지만 보관하려면 닫아야 하는 것(뽑기만 하는 추첨). */ quiet: Call[];
  tvs: number;
  /** 아직 받아 가지 않은 경품. */ rewardsLeft: number;
  reports: number;
};

const KIND: Record<string, string> = { poll: "투표", quiz: "퀴즈", qa: "Q&A", survey: "만족도 평가", draw: "추첨", photo: "참가자 사진", board: "게시글" };

export function closeFactsOf(event: Loose, workspace: Loose): CloseFacts {
  const people = rows(workspace.participants);
  const modules = rows(workspace.modules).filter((item) => text(item.id) && text(item.status).toUpperCase() === "OPEN");
  const answered = (id: string) => [...rows(workspace.responses), ...rows(workspace.questions), ...rows(workspace.photos), ...rows(workspace.posts), ...rows(workspace.drawEntries)].filter((item) => item.moduleId === id).length;
  const close = (id: string): Call => ({ command: "module.status", payload: { id, status: "CLOSED" } });

  const live = record(workspace.quizLive);
  const running = live?.active === true ? live : null;
  const inLive = Array.isArray(running?.moduleIds) ? (running.moduleIds as unknown[]) : [];
  const sets = rows(workspace.quizSets);
  const setOf = (id: string) => sets.find((set) => Array.isArray(set.moduleIds) && (set.moduleIds as unknown[]).includes(id));

  const events: OpenEvent[] = [];
  if (running) {
    const set = sets.find((item) => item.id === running.setId);
    events.push({ key: "quizLive", title: text(set?.title) || "퀴즈", kind: "진행 중인 퀴즈", survey: false, running: true, received: 0, calls: [{ command: "quiz.live.end", payload: { expectedRevision: Number(running.revision) || 0 } }] });
  }
  for (const item of modules) {
    const [id, type] = [text(item.id), text(item.type)];
    if (type === "draw" && item.entryMode !== "ENTRY") continue;
    if (type === "quiz") {
      if (inLive.includes(id)) continue;
      // 같은 퀴즈의 문제가 여럿 열려 있어도 운영자에게는 퀴즈 하나다.
      const set = setOf(id);
      const key = set ? `quiz:${text(set.id)}` : `quiz:${id}`;
      const known = events.find((entry) => entry.key === key);
      if (known) { known.calls.push(close(id)); known.received += answered(id); continue; }
      events.push({ key, title: text(set?.title) || text(item.title) || "퀴즈", kind: KIND.quiz, survey: false, running: false, received: answered(id), calls: [close(id)] });
      continue;
    }
    events.push({ key: id, title: text(item.title) || KIND[type] || "이벤트", kind: KIND[type] ?? "이벤트", survey: type === "survey", running: false, received: answered(id), calls: [close(id)] });
  }
  const vote = record(workspace.voteConfig);
  if (text(vote?.status).toUpperCase() === "OPEN") {
    events.push({ key: "vote", title: text(vote?.title) || "투표", kind: KIND.poll, survey: false, running: false, received: rows(workspace.votes).length, calls: [{ command: "vote.config.save", payload: { status: "CLOSED" } }] });
  }
  // 룰렛은 여러 개일 수 있다. 예전부터 있던 하나는 id가 없다(server/roulette-wheels.js).
  const wheels = [{ id: "", version: workspace.rouletteConfigVersion, config: record(workspace.rouletteConfig) }, ...rows(workspace.roulettes).filter((item) => text(item.id)).map((item) => ({ id: text(item.id), version: item.version, config: item }))];
  for (const { id, version, config } of wheels) {
    if (text(config?.status).toUpperCase() !== "OPEN") continue;
    events.push({
      key: id ? `roulette:${id}` : "roulette", title: text(config?.name) || "룰렛", kind: "룰렛", survey: false, running: false, received: rows(workspace.rouletteResults).filter((item) => text(item.rouletteId) === id).length,
      calls: [{ command: "roulette.config.save-reviewed", payload: { ...(id ? { id } : {}), expectedVersion: Number(version) || 0, status: "CLOSED" } }],
    });
  }

  const proof = record(workspace.archivePreconditions);
  const capacity = Number(event.capacity) || 0;
  const confirmed = people.filter((person) => person.status === "APPROVED").length;
  return {
    name: text(event.name), stage: text(event.stage).toUpperCase(),
    // 취소 기록이 남은 신청은 서버가 바꾸지 않는다: 참가자 명단에서 따로 확인한다.
    pendingIds: people.filter((person) => person.status === "PENDING" && person.cancelled !== true && text(person.id)).map((person) => text(person.id)),
    room: capacity > 0 ? Math.max(0, capacity - confirmed) : null,
    confirmText: record(record(record(workspace.autoNotify)?.rules)?.confirmed)?.enabled === true,
    registrationOpen: workspace.registrationOpen === true,
    unreadable: !(proof?.participantsAvailable === true && proof.modulesAvailable === true && proof.registrationAvailable === true),
    events,
    quiet: modules.filter((item) => item.type === "draw" && item.entryMode !== "ENTRY").map((item) => close(text(item.id))),
    tvs: rows(workspace.screens).filter((screen) => !screen.deletedAt).length,
    rewardsLeft: rows(workspace.rewards).filter((reward) => reward.status !== "RECEIVED" && reward.status !== "CANCELLED").length,
    reports: rows(workspace.reports).length,
  };
}

export type CloseAsk = "early" | "pending" | "events" | "survey" | "end" | "report" | "done" | "archive" | "archived";

/** 이 계정이 보낼 수 있는 명령인지. */
export type Can = (command: string) => boolean;

/** 지금 행사에서 물어볼 것의 차례. began은 창을 열 때의 단계다: 종료한 행사에서 열면 보관을 묻고, 방금 종료했으면 보고서로 이어진다. */
export function asksOf(facts: CloseFacts, began: string, can: Can = () => true): CloseAsk[] {
  if (facts.stage === "ARCHIVED") return ["archived"];
  if (began === "ENDED") return [...(facts.events.length ? (["events"] as const) : []), "archive"];
  if (facts.stage === "ENDED") return [...(can("report.create") ? (["report"] as const) : []), "done"];
  // 이 계정이 할 수 없는 일은 묻지 않는다. 남는 것은 종료를 묻는 화면이 알려 준다(leftWords). 진행 중인 퀴즈만은 끝내야 종료되므로 늘 묻는다.
  const open = facts.events.filter((item) => !item.survey);
  return [
    ...(facts.stage === "LIVE" ? [] : (["early"] as const)),
    ...(facts.pendingIds.length && can("participant.status") ? (["pending"] as const) : []),
    ...(open.length && (can("module.status") || open.some((item) => item.running)) ? (["events"] as const) : []),
    ...(facts.events.some((item) => item.survey) && can("module.status") ? (["survey"] as const) : []),
    "end",
  ];
}

/** 이 질문이 닫을 이벤트. 종료할 때는 만족도 평가를 따로 묻고, 보관할 때는 모두 닫는다. */
export function closing(facts: CloseFacts, ask: "events" | "survey"): OpenEvent[] {
  if (facts.stage === "ENDED") return facts.events;
  return facts.events.filter((item) => item.survey === (ask === "survey"));
}

const PEOPLE_AT_ONCE = 500;
export function pendingCalls(facts: CloseFacts, status: "APPROVED" | "CANCELLED"): Call[] {
  const calls: Call[] = [];
  for (let from = 0; from < facts.pendingIds.length; from += PEOPLE_AT_ONCE) {
    calls.push({ command: "participant.status", payload: { ids: facts.pendingIds.slice(from, from + PEOPLE_AT_ONCE), status, expectedStatus: "PENDING" } });
  }
  return calls;
}
const closeForm = (facts: CloseFacts): Call[] => (facts.registrationOpen ? [{ command: "form.close", payload: {} }] : []);
export function endCalls(facts: CloseFacts): Call[] {
  return facts.stage === "ENDED" ? [] : [...closeForm(facts), { command: "event.stage", payload: { stage: "ENDED" } }];
}
export function archiveCalls(facts: CloseFacts): Call[] {
  return facts.stage === "ARCHIVED" ? [] : [...closeForm(facts), ...facts.quiet, { command: "event.stage", payload: { stage: "ARCHIVED" } }];
}

/** 종료하면 달라지는 것. */
export function endWords(facts: CloseFacts): string[] {
  return [
    ...(facts.registrationOpen ? ["참가 신청을 그만 받습니다"] : []),
    "참가자를 더 넣거나 바꿀 수 없습니다",
    "입장·퇴장을 더 기록할 수 없습니다",
    ...(facts.tvs ? [`TV ${facts.tvs}대의 화면이 내려갑니다`] : []),
  ];
}
/** 정리하지 않고 종료하면 그대로 남는 것. 없으면 빈 줄. */
export function leftWords(facts: CloseFacts): string {
  const open = facts.events.filter((item) => !item.survey).length;
  const left = [...(facts.pendingIds.length ? [`승인 대기 ${facts.pendingIds.length.toLocaleString("ko-KR")}명`] : []), ...(open ? [`열린 이벤트 ${open}개`] : [])];
  return left.length ? `${left.join("과 ")}${open ? "는" : "은"} 그대로 남습니다.` : "";
}
/** 종료하면 더 고칠 수 없는 것: 서버는 종료한 행사의 참가자와 출입 기록을 바꾸지 않는다. 그래서 종료를 묻는 화면이 먼저 말한다. */
export function lastChanceWords(review: { cancellationReview: number; attendanceReview: number }): string {
  const people = [
    ...(review.cancellationReview ? [`취소 기록과 신청 상태가 다른 사람 ${review.cancellationReview}명`] : []),
    ...(review.attendanceReview ? [`입장·퇴장 기록이 맞지 않는 사람 ${review.attendanceReview}명`] : []),
  ];
  return people.length ? `${people.join(", ")}이 있습니다. 종료하면 더 고칠 수 없습니다.` : "";
}
export function archiveWords(facts: CloseFacts): string[] {
  return [
    "모든 화면이 보기만 할 수 있게 됩니다",
    "문자·알림톡을 더 보낼 수 없습니다",
    "참가자 페이지와 티켓이 닫힙니다",
    ...(facts.rewardsLeft ? [`아직 받아 가지 않은 경품 ${facts.rewardsLeft}건을 더 기록할 수 없습니다`] : []),
  ];
}
export function reportTitle(name: string): string { return `${name || "행사"} 결과 보고서`.slice(0, 100); }
