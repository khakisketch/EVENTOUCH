// 띄운 뒤의 순수 모델: 지금 상태를 한 문장으로 말하고, 다음 할 일을 버튼 하나로 준다(「1번 문제가 나오고 있습니다」 → 「정답 공개」).
// 모든 말과 버튼은 서버 값에서만 나온다: 창을 닫았다 열거나 다른 운영자가 눌러도 같은 자리에서 이어진다.
// (테스트가 이 파일을 그대로 불러오므로 실행 시점 import는 두지 않는다. 필요한 계산은 부르는 쪽이 넣어 준다.)

import type { BoardCard, BoardPick, BoardProgram, BoardSource, BoardTier, Step } from "./live-board-model";

export type RunAct =
  /** 명령을 보낸다. show는 지금 이 이벤트가 나오는 화면들에 띄운다. follow = 그 뒤에 이어서 볼 카드. */
  | { do: "steps"; steps: Step[]; follow?: string }
  /** 되돌릴 수 없는 일(마감, 화면 없이 뽑기): 먼저 묻는다. of = 이 질문이 맞는 상태. 묻는 동안 달라지면 질문을 거둔다. */
  | { do: "ask"; question: string; sub: string; stay: string; go: string; steps: Step[]; of?: string }
  /** 돌리기 · 멈추기(그 순간 서버가 뽑는다) · 돌리기 취소 */
  | { do: "spin" } | { do: "cancelSpin" } | { do: "stop"; count: number }
  /** 다음 등수로: 화면을 「n등을 뽑을 차례」로 바꾼다. */
  | { do: "arm"; steps: Step[] }
  /** 자리에 없는 사람 고르기 → 당첨 취소 → 다시 뽑기 */
  | { do: "absent"; picks: BoardPick[] }
  /** 주관식 문제에 적은 답 보기 */
  | { do: "answers"; quizId: string }
  | { do: "questions" | "lower" | "where" | "rewards" | "close" };
export type RunButton = { label: string; act: RunAct; disabled?: boolean };
export type RunView = {
  title: string; note: string;
  /** 운영자만 보는 한 줄(정답, 뽑힌 사람). */ hint?: string;
  primary?: RunButton;
  /** 안내와 주 버튼 사이의 넓은 버튼(「자리에 없어요 · 다시 뽑기」). */ aside?: RunButton;
  /** 주 버튼 왼쪽의 회색 버튼. */ second?: RunButton;
  link?: RunButton;
  /** 스페이스 키나 발표용 리모컨으로도 주 버튼을 누를 수 있다: 무대에서 이어 넘기는 단계뿐이고, 마감·뽑기·내리기는 아니다(기획서 QZ-05 · LD-07). */
  keys?: true;
};

export type RunFacts = {
  /** 지금 나오는 화면이 하나라도 있는지, 그중 TV·대형 화면이 있는지. */ shown: boolean; onTv: boolean;
  /** 추첨을 화면에서 돌릴 수 있는 계정인지. */ canSpin: boolean;
  spinning: boolean;
  /** 추첨: 이만큼 뽑은 상태에서 「n등을 뽑을 차례」로 넘어왔다. */ armedAt: number | null;
  next: (program: BoardProgram) => { tier: BoardTier | null; left: number };
  over: boolean;
  quizIds: string[];
};

const LOWER: RunButton = { label: "내리기", act: { do: "lower" } };
/** 받기만 하는 이벤트(별점, 룰렛)는 이어서 할 일이 없다: 주 버튼은 창만 닫는다. 끝내는 버튼이 그 자리에 있으면 「창 닫기」로 알고 누른다. */
const DONE: RunButton = { label: "확인", act: { do: "close" } };
const CLOSE: RunButton = { label: "닫기", act: { do: "close" } };
const RUN_MAX = 20;

/** 끝난 것: 나오는 화면이 없으면 「나오고 있습니다」라고 하지 않고, 내릴 것도 없다. */
const ended = (facts: RunFacts, showing: string, over: string, note: string): RunView => (facts.shown
  ? { title: showing, note, primary: LOWER }
  : { title: over, note, primary: CLOSE, link: { label: "화면에 띄우기", act: { do: "where" } } });

function drawView(program: BoardProgram, facts: RunFacts): RunView {
  const away: RunButton = facts.shown ? LOWER : { label: "화면에 띄우기", act: { do: "where" } };
  const spin = facts.onTv && facts.canSpin;
  const who = `${program.limit}${program.company ? "입장한 업체" : { in: "입장한 사람", lucky: "번호를 받은 사람", enter: "응모한 사람" }[program.pool]}`;
  const unit = program.company ? "곳" : "명";
  if (program.reveal) {
    const { by, revealed, values, outcomeId } = program.reveal;
    const cell = by === "name" ? "글자" : "칸";
    return {
      title: by === "name" ? "이름을 한 글자씩 보이고 있습니다" : "번호를 한 칸씩 보이고 있습니다", note: `${values.length}${cell} 가운데 ${revealed}${cell}${by === "name" ? "가" : "이"} 나왔습니다.`,
      primary: { label: revealed + 1 >= values.length ? `마지막 ${cell} 보이기` : `다음 ${cell} 보이기`, act: { do: "steps", steps: [{ command: "draw.reveal.next", payload: { id: program.id, outcomeId, expectedRevealed: revealed } }] } }, link: away, keys: true,
      aside: values.length - revealed > 1 ? { label: `남은 ${cell} 모두 보이기`, act: { do: "steps", steps: [{ command: "draw.reveal.all", payload: { id: program.id, outcomeId, expectedRevealed: revealed } }] } } : undefined,
    };
  }
  if (program.entryOpen) {
    return {
      title: "응모를 받고 있습니다", note: `${program.entries}명이 응모했습니다.`, link: away,
      primary: { label: "응모 마감", act: { do: "ask", question: "응모를 마감할까요?", sub: "마감하면 더 응모할 수 없고, 당첨자를 뽑을 수 있습니다.", stay: "계속 받기", go: "마감하기", steps: [{ command: "module.status", payload: { id: program.moduleId, status: "CLOSED" } }] } },
    };
  }
  if (facts.spinning) return { title: "돌아가고 있습니다", note: "무대에서 신호를 주면 멈추세요.", keys: true, primary: { label: "멈추기", act: { do: "stop", count: countOf(program, facts) } }, link: { label: "돌리기 취소", act: { do: "cancelSpin" } } };

  const valid = program.picks.filter((pick) => !pick.cancelled);
  const last = valid[valid.length - 1];
  const { tier, left } = facts.next(program);
  /** 화면 없이 뽑는 것은 무대에서 이어 가는 일이 아니라서 먼저 묻는다. 이미 뽑혔으면(응답을 놓쳤거나 다른 사람이 뽑았으면) 이 질문은 거둔다. */
  const quiet = (): RunAct => {
    const count = countOf(program, facts);
    return {
      do: "ask", of: `${program.winners}`, question: `${tier ? `${tier.name} ` : ""}당첨자 ${count}${unit}을 지금 뽑을까요?`, sub: "TV에는 나오지 않습니다. 뽑으면 바로 당첨으로 기록됩니다.", stay: "취소", go: "뽑기",
      steps: [{ command: "draw.program.run", payload: { id: program.id, expectedRevision: program.revision, count } }],
    };
  };
  if (last && facts.armedAt !== program.winners) {
    const same = valid.filter((pick) => pick.tier === last.tier).reverse();
    const lastTier = program.tiers.find((item) => (item.prize ? `${item.name} ${item.prize}`.slice(0, 80) : item.name) === last.tier);
    const name = lastTier?.name ?? "";
    const again = Boolean(tier && name && tier.name === name);
    const absent: RunButton = { label: "자리에 없어요 · 다시 뽑기", act: { do: "absent", picks: same } };
    const title = name ? `${name}이 나왔습니다` : "당첨자가 나왔습니다";
    const names = same.map((pick) => pick.name).reverse();
    const hint = `당첨 ${names.length > 3 ? `${names.slice(-3).join(", ")} 외 ${names.length - 3}${unit}` : names.join(", ")}`;
    if (facts.over) return { title, note: "추첨이 모두 끝났습니다.", hint, aside: absent, primary: facts.shown ? LOWER : { label: "닫기", act: { do: "close" } }, link: { label: "경품 지급하러 가기", act: { do: "rewards" } } };
    const go = (label: string): RunButton => ({ label, act: spin ? { do: "spin" } : quiet() });
    if (again || !tier) {
      return { title, note: `${name ? `${name}은 ` : ""}${left}${unit} 더 뽑습니다.`, hint, aside: absent, primary: go(program.atOnce && left > 1 ? `${left}${unit} 더 뽑기` : `${name ? `${name} ` : ""}한 ${program.company ? "곳" : "명"} 더 뽑기`), link: away, ...(spin ? { keys: true } : {}) };
    }
    return {
      title, note: `다음은 ${tier.name}입니다.`, hint, aside: absent, link: away, keys: true,
      primary: { label: `${tier.name} 뽑기`, act: { do: "arm", steps: facts.onTv ? [{ show: { type: "draw", moduleId: program.moduleId, ready: true, programId: program.id } }] : [] } },
    };
  }
  const none = program.eligible === 0;
  const people = program.eligible === null ? `${who} 중에서` : `${who} ${program.eligible}${unit} 중에서`;
  return {
    title: tier ? `${tier.name}을 뽑을 차례입니다` : "당첨자를 뽑을 차례입니다",
    note: none ? `지금 뽑을 수 있는 ${program.company ? "업체가" : "사람이"} 없습니다.` : `${people} ${left}${unit}을 ${left > 1 && !program.atOnce ? (program.company ? "하나씩 " : "한 명씩 ") : ""}뽑습니다.${spin && !program.winners ? " 스페이스 키로 돌리고 멈춥니다. TV 앞에서 눌러도 됩니다." : ""}`,
    ...(spin && !none ? { keys: true } : {}),
    primary: { label: spin ? "돌리기" : "화면 없이 뽑기", disabled: none, act: spin ? { do: "spin" } : quiet() }, link: away,
  };
}

/** 한 번에 뽑을 사람 수: 한꺼번에 뽑는 추첨은 그 등수에서 남은 사람 모두, 아니면 한 명. */
export function countOf(program: BoardProgram, facts: Pick<RunFacts, "next">): number {
  return program.atOnce ? Math.max(1, Math.min(RUN_MAX, facts.next(program).left)) : 1;
}

function quizView(card: BoardCard, source: BoardSource, facts: RunFacts): RunView {
  const live = source.quizLive;
  const away: RunButton = facts.shown ? LOWER : { label: "화면에 띄우기", act: { do: "where" } };
  if (facts.over || !live?.active) return ended(facts, "순위가 나오고 있습니다", "퀴즈를 마쳤습니다", "퀴즈가 모두 끝났습니다.");
  const next: Step = { command: "quiz.live.next", payload: { expectedRevision: live.revision } };
  const quiz = source.quizzes.find((item) => item.id === live.moduleIds[live.index]);
  if (live.phase === "INTRO") return { title: "곧 시작한다고 나오고 있습니다", note: `모두 ${live.moduleIds.length}문제입니다. 스페이스 키나 발표용 리모컨으로도 넘길 수 있습니다.`, primary: { label: "첫 번째 문제 내기", act: { do: "steps", steps: [next] } }, link: away, keys: true };
  if (live.phase === "QUESTION" || live.phase === "CLOSED") {
    return { title: `${live.index + 1}번 문제가 나오고 있습니다`, note: `${quiz?.answered ?? 0}명이 답했습니다.`, hint: quiz?.answers.length ? `정답은 「${quiz.answers[0]}」입니다.` : undefined, primary: { label: "정답 공개", act: { do: "steps", steps: [next] } }, link: away, keys: true };
  }
  // 묶지 않은 문제를 모두 진행할 때는 시작한 뒤 더한 문제가 대기열 끝에 붙는다.
  const more = live.setId ? 0 : source.quizzes.filter((item) => !item.revealed && !live.moduleIds.includes(item.id)).length;
  const note = quiz?.answered ? `${quiz.answered}명 가운데 ${quiz.correct}명이 맞혔습니다.` : "답한 사람이 없습니다.";
  const aside: RunButton | undefined = quiz?.written.length ? { label: "적은 답 보기", act: { do: "answers", quizId: quiz.id } } : undefined;
  if (live.index + 1 < live.moduleIds.length || more > 0) return { title: "정답이 나오고 있습니다", note, primary: { label: "다음 문제", act: { do: "steps", steps: [next] } }, link: away, aside, keys: true };
  // 마지막 문제: 순위를 띄우고 진행을 끝낸다. 답한 사람이 없으면 띄울 순위가 없으므로 끝내기만 한다.
  const answered = facts.quizIds.some((id) => (source.quizzes.find((item) => item.id === id)?.answered ?? 0) > 0) && source.quizRankCount > 0;
  const setId = card.key.startsWith("quizSet:") ? card.key.slice(8) : "";
  return {
    title: "정답이 나오고 있습니다", note, link: away, aside, ...(answered && facts.onTv ? { keys: true } : {}),
    primary: answered && facts.onTv
      ? { label: "순위 보기", act: { do: "steps", steps: [{ show: { type: "quizrank", ...(setId ? { setId } : {}) } }, next] } }
      : { label: "퀴즈 끝내기", act: { do: "ask", question: "퀴즈를 끝낼까요?", sub: "끝내면 이 퀴즈는 다시 진행할 수 없습니다.", stay: "계속하기", go: "끝내기", steps: [next] } },
  };
}

/** 지금 이 이벤트의 상태와 다음 할 일. */
export function runView(card: BoardCard, source: BoardSource, facts: RunFacts): RunView {
  const id = card.key.slice(card.key.indexOf(":") + 1);
  const away: RunButton = facts.shown ? LOWER : { label: "화면에 띄우기", act: { do: "where" } };
  const status = (next: "OPEN" | "CLOSED"): Step[] => [{ command: "module.status", payload: { id, status: next } }];
  const module = source.modules.find((item) => item.id === id);
  if (card.kind === "draw") {
    const program = source.drawPrograms.find((item) => item.id === id);
    if (program) return drawView(program, facts);
  }
  if (card.kind === "quiz") return quizView(card, source, facts);
  if (card.kind === "poll" || card.kind === "teamVote") {
    const people = card.kind === "poll" ? module?.received ?? 0 : source.vote?.voters ?? 0;
    const close: Step[] = card.kind === "poll" ? status("CLOSED") : [{ command: "vote.config.save", payload: { status: "CLOSED", resultsPublished: true } }];
    if (facts.over) return ended(facts, "투표 결과가 나오고 있습니다", "투표를 마감했습니다", `모두 ${people}명이 투표했습니다.`);
    if (card.kind === "teamVote" && source.vote?.status === "CLOSED") return { title: "투표를 마감했습니다", note: `모두 ${people}명이 투표했습니다. 결과는 아직 보이지 않습니다.`, primary: { label: "결과 보여 주기", act: { do: "steps", steps: [{ command: "vote.config.save", payload: { resultsPublished: true } }, ...(facts.onTv ? [{ show: { type: "vote" } }] : [])] } }, link: away };
    return {
      title: "투표를 받고 있습니다", note: `${people}명이 투표했습니다.`, link: away,
      primary: { label: "투표 마감", act: { do: "ask", question: "투표를 마감할까요?", sub: facts.onTv ? "마감하면 더 투표할 수 없고, 결과가 화면에 나옵니다." : "마감하면 더 투표할 수 없습니다.", stay: "계속 받기", go: "마감하기", steps: close } },
    };
  }
  if (card.kind === "qa" && module) {
    const mine = source.questions.filter((question) => question.moduleId === id);
    const picked = mine.filter((question) => question.approved).length;
    const edited = mine.filter((question) => question.edit).length;
    const open = module.status === "OPEN";
    return {
      title: picked ? (facts.shown ? "고른 질문이 나오고 있습니다" : "보여 줄 질문을 골랐습니다") : open ? "질문을 받고 있습니다" : "질문을 그만 받았습니다",
      note: `질문 ${mine.length}개가 들어왔습니다.${picked ? ` 그중 ${picked}개를 골랐습니다.` : ""}${open || !picked ? "" : " 질문은 더 받지 않습니다."}${edited ? ` 참가자가 고친 질문 ${edited}개를 확인해 주세요.` : ""}`,
      primary: { label: picked ? "다른 질문 고르기" : "질문 고르기", act: { do: "questions" } }, link: away,
    };
  }
  if (card.kind === "survey" && module) {
    const note = `${module.received}명이 별점을 남겼습니다.`;
    if (facts.over) return { title: "별점을 그만 받았습니다", note, primary: CLOSE };
    return {
      title: "별점을 받고 있습니다", note, link: away, primary: DONE,
      second: { label: "그만 받기", act: { do: "ask", question: "별점을 그만 받을까요?", sub: "그만 받으면 더 남길 수 없고, 화면에서도 내려갑니다.", stay: "계속 받기", go: "그만 받기", steps: status("CLOSED") } },
    };
  }
  const wheel = source.roulettes.find((item) => item.key === card.key);
  if (wheel) {
    const left = wheel.prizes.filter((prize) => !prize.noReward && prize.quantity !== null).reduce((sum, prize) => sum + Math.max(0, Number(prize.quantity) - prize.won), 0);
    const endless = wheel.prizes.some((prize) => !prize.noReward && prize.quantity === null);
    const spun = wheel.spins ? `${wheel.spins}번 돌렸습니다.` : "아직 아무도 돌리지 않았습니다.";
    if (wheel.status !== "OPEN") return { title: "룰렛을 끝냈습니다", note: wheel.spins ? spun : "아무도 돌리지 않았습니다.", primary: CLOSE, link: { label: "룰렛 다시 열기", act: { do: "where" } } };
    return {
      title: "룰렛이 열려 있습니다", note: `${spun}${endless ? "" : left ? ` 경품이 ${left}개 남았습니다.` : " 경품이 모두 나갔습니다."}`, hint: `참가자는 휴대폰의 「프로그램」에서 돌립니다.${facts.onTv ? " TV 앞에서는 「돌리기」나 스페이스 키로 돌립니다." : ""}`, link: away, primary: DONE,
      second: { label: "룰렛 끝내기", act: { do: "ask", question: "룰렛을 끝낼까요?", sub: "끝내면 참가자가 더 돌릴 수 없고, 화면에서도 내려갑니다.", stay: "계속 열어 두기", go: "끝내기", steps: [{ command: "roulette.config.save-reviewed", payload: { ...wheel.target, status: "CLOSED" } }] } },
    };
  }
  if (card.kind === "scene") {
    const at = source.scenes.findIndex((scene) => scene.id === id);
    const to = (scene: BoardSource["scenes"][number] | undefined, label: string): RunButton | undefined => (scene ? { label, act: { do: "steps", steps: [{ show: { type: "scene", sceneId: scene.id } }], follow: `scene:${scene.id}` } } : undefined);
    const next = source.scenes[at + 1];
    const before = at > 0 ? source.scenes[at - 1] : undefined;
    if (!next && !before) return { title: "화면에 나오고 있습니다", note: "", primary: LOWER };
    return { title: "화면에 나오고 있습니다", note: next ? `다음은 「${next.title || "제목 없는 화면"}」입니다.` : "마지막 화면입니다.", primary: to(next, "다음 화면") ?? to(before, "이전 화면"), second: next ? to(before, "이전 화면") : undefined, link: LOWER };
  }
  if (card.kind === "rank") return { title: "순위가 나오고 있습니다", note: `${source.quizRankCount}명의 순위입니다.`, primary: LOWER };
  if (card.kind === "lucky") return { title: "번호가 나오고 있습니다", note: "참가자마다 자기 번호가 보입니다.", primary: LOWER };
  if (card.kind === "pick" && module) return pickView(id, module, facts, away, status);
  return { title: "화면에 나오고 있습니다", note: "", primary: facts.shown ? LOWER : { label: "닫기", act: { do: "close" } } };
}

/** 예전에 만든 간단 추첨: 응모 받기 → 마감 → 뽑기 → 공개. */
function pickView(id: string, module: BoardSource["modules"][number], facts: RunFacts, away: RunButton, status: (next: "OPEN" | "CLOSED") => Step[]): RunView {
  const last = module.lastDraw;
  if (last && !last.published) {
    return {
      title: "당첨자를 뽑았습니다", note: `${last.names.join(", ")} · 아직 화면에 나오지 않습니다.`, link: away,
      primary: { label: "결과 공개", act: { do: "steps", steps: [{ command: "draw.publish", payload: { id, expectedDrawId: last.id } }, ...(facts.onTv ? [{ show: { type: "draw", moduleId: id, drawId: last.id } }] : [])] } },
    };
  }
  if (module.entry && module.status === "OPEN") {
    return { title: "응모를 받고 있습니다", note: `${module.entries}명이 응모했습니다.`, link: away, primary: { label: "응모 마감", act: { do: "ask", question: "응모를 마감할까요?", sub: "마감하면 더 응모할 수 없고, 당첨자를 뽑을 수 있습니다.", stay: "계속 받기", go: "마감하기", steps: status("CLOSED") } } };
  }
  if (module.status === "CLOSED" && !module.entry) return { title: "추첨이 끝났습니다", note: last ? `${last.names.join(", ")}` : "", primary: facts.shown ? LOWER : { label: "닫기", act: { do: "close" } } };
  return {
    title: last ? "당첨자가 나왔습니다" : "당첨자를 뽑을 차례입니다", note: last ? last.names.join(", ") : `${module.entry ? "응모한 사람" : "입장한 사람"} 중에서 1명을 뽑습니다.`, link: away,
    primary: { label: last ? "한 명 더 뽑기" : "뽑기", act: { do: "steps", steps: [{ command: "draw.run", payload: { id, count: 1 } }] } },
  };
}

// ---- 끝난 이벤트의 결과 ----------------------------------------------------------------------------

export type ResultRow = { key: string; lead?: string; title: string; end?: string; /** 0~1 막대 길이 */ bar?: number; /** 누르면 볼 수 있는 적은 답의 문제(주관식) */ quizId?: string };

/** 「이렇게 끝났습니다」에 보일 줄. */
export function resultRows(card: Pick<BoardCard, "key" | "kind">, source: BoardSource, quizIds: string[]): ResultRow[] {
  const id = card.key.slice(card.key.indexOf(":") + 1);
  const module = source.modules.find((item) => item.id === id);
  if (card.kind === "draw") {
    const picks = source.drawPrograms.find((item) => item.id === id)?.picks.filter((pick) => !pick.cancelled) ?? [];
    // 마지막에 뽑은 등수가 가장 높은 등수다.
    return [...picks].reverse().map((pick) => ({ key: String(pick.index), lead: pick.tier.split(" ")[0] || "당첨", title: pick.name, end: pick.tier.includes(" ") ? pick.tier.slice(pick.tier.indexOf(" ") + 1) : undefined }));
  }
  if (card.kind === "pick" && module) return (module.lastDraw?.names ?? []).map((name, index) => ({ key: String(index), title: name }));
  const bars = (items: Array<{ key: string; title: string; count: number }>, unit: string): ResultRow[] => {
    const top = Math.max(1, ...items.map((item) => item.count));
    return items.map((item) => ({ key: item.key, title: item.title, end: `${item.count}${unit}`, bar: item.count / top }));
  };
  if (card.kind === "poll" && module) {
    const answers = source.responses.filter((response) => response.moduleId === id);
    const items = module.options.map((title, index) => ({ key: String(index), title, count: answers.filter((response) => response.answer === title).length }));
    return bars(module.ranking ? [...items].sort((a, b) => b.count - a.count) : items, "표");
  }
  if (card.kind === "teamVote" && source.vote) return bars([...source.vote.teams].sort((a, b) => b.votes - a.votes).map((team) => ({ key: team.id, title: team.name, count: team.votes })), "표");
  if (card.kind === "survey" && module) {
    const answers = source.responses.filter((response) => response.moduleId === id);
    return module.questions.map((title, index) => {
      const scores = answers.map((response) => Number(response.ratings[title])).filter((value) => Number.isFinite(value) && value > 0);
      const mean = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
      return { key: String(index), title, end: mean === null ? "답 없음" : `${mean.toFixed(1)}점`, bar: mean === null ? 0 : mean / 5 };
    });
  }
  if (card.kind === "quiz") {
    return quizIds.flatMap((quizId, index) => { const quiz = source.quizzes.find((item) => item.id === quizId); return quiz ? [{ key: quizId, lead: `${index + 1}`, title: quiz.title, end: quiz.answered ? `${quiz.answered}명 중 ${quiz.correct}명 맞힘` : "답 없음", ...(quiz.written.length ? { quizId } : {}) }] : []; });
  }
  if (card.kind === "qa") return source.questions.filter((question) => question.moduleId === id).map((question) => ({ key: question.id, title: question.text, end: question.approved ? "보여 줌" : undefined }));
  if (card.kind === "roulette") return (source.roulettes.find((item) => item.key === card.key)?.prizes ?? []).map((prize) => ({ key: prize.id, title: prize.label, end: `${prize.won}명${prize.quantity === null ? "" : ` / ${prize.quantity}개`}` }));
  return [];
}
