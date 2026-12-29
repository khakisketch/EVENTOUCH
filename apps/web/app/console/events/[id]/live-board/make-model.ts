// 이벤트 만들기·고치기의 순수 모델: 종류마다 무엇을 어떤 차례로 묻는지, 적은 것이 맞는지, 저장할 때 보낼 명령이 무엇인지.
// 한 화면에 하나만 묻는다(DESIGN.md 「하나씩 묻기」). 고칠 때는 같은 질문 하나만 다시 묻고 바로 저장한다.
// (테스트가 이 파일을 그대로 불러오므로 실행 시점 import는 두지 않는다.)

import type { BoardCard, BoardProgram, BoardSource, Pool } from "./live-board-model";

export type MakeKind = "draw" | "wheel" | "quiz" | "vote" | "qna" | "rate";
export type StepId = "name" | "pool" | "range" | "gifts" | "prizes" | "q1" | "q2" | "q3" | "q3s" | "qmore" | "ask" | "opts" | "many" | "stars" | "groups" | "firms" | "company" | "repeat" | "show" | "time" | "order" | "when" | "who";

export type QuizDraft = {
  /** 이미 저장된 문제. */ id?: string;
  /** 답을 받은 문제는 바꿀 수 없다. */ locked?: boolean;
  text: string;
  /** 보기를 고르게 하면 "choice", 직접 쓰게 하면 "text". */ kind: "choice" | "text";
  options: string[]; right: number;
  /** 직접 쓰는 문제에서 맞는 답으로 볼 말들. */ words: string[];
};
export type Draft = {
  kind: MakeKind;
  name: string;
  pool: Pool;
  /** 럭키번호의 시작과 끝. */ range: [string, string];
  /** 1등부터. */ gifts: Array<{ name: string; prize: string; count: string }>;
  /** 이 그룹·이 업체에서만 뽑는다. 비어 있으면 모두. */ groups: string[]; firms: string[];
  company: boolean;
  repeat: "EVENT" | "PROGRAM" | "NONE";
  /** 한 명씩 · 한꺼번에 · 한 글자(칸)씩. */ show: "one" | "all" | "letters";
  prizes: Array<{ id: string; label: string; count: string; /** 수량 제한 없음 */ endless: boolean; weight: number | null; /** 받아도 경품이 없는 칸(예전에 개수를 정해 둔 꽝). */ empty: boolean }>;
  /** 꽝일 때 나올 말. 비우면 꽝이 없다. */ miss: string;
  missId: string; missWeight: number | null; /** 예전 룰렛에서 꽝이 있던 자리. null이면 맨 끝. */ missAt: number | null;
  /** 룰렛을 돌릴 수 있는 시간(datetime-local 값). */ from: string; to: string;
  ask: string;
  options: Array<{ id?: string; text: string }>;
  /** 한 사람이 고르는 개수. 1이면 보통 투표. */ picks: number;
  /** 표가 많은 순서로 보인다. */ ranking: boolean;
  /** 결과를 마감한 뒤에만 보인다. */ afterClose: boolean;
  stars: string[];
  quizzes: QuizDraft[];
  cur: QuizDraft;
  /** 고치는 문제의 자리. 새 문제면 quizzes.length. */ at: number;
};

export function blankQuiz(): QuizDraft { return { text: "", kind: "choice", options: ["", "", "", ""], right: -1, words: [""] }; }

export function blankDraft(kind: MakeKind, source: Pick<BoardSource, "lucky"> | null, id: () => string): Draft {
  return {
    kind,
    name: kind === "qna" ? "연사에게 질문하기" : kind === "rate" ? "행사 만족도 조사" : "",
    pool: "in", range: [String(source?.lucky.min ?? 1), String(source?.lucky.max ?? 900)],
    gifts: [{ name: "", prize: "", count: "1" }], groups: [], firms: [], company: false, repeat: "EVENT", show: "one",
    prizes: [{ id: id(), label: "", count: "", endless: false, weight: null, empty: false }], miss: "다음 기회에", missId: id(), missWeight: null, missAt: null, from: "", to: "",
    ask: "", options: [{ text: "" }, { text: "" }], picks: 1, ranking: false, afterClose: true,
    stars: ["전반적인 만족도", "콘텐츠 구성", "현장 운영", "행사장 편의성", "재참석 의향"],
    quizzes: [], cur: blankQuiz(), at: 0,
  };
}

/** 만들 때 묻는 차례. 답에 따라 끼어드는 질문(번호 범위, 직접 쓰는 정답, 몇 개까지)은 바로 앞 질문과 같은 자리로 친다. */
export const PATHS: Record<MakeKind, StepId[]> = {
  draw: ["name", "pool", "gifts"], wheel: ["name", "prizes"], quiz: ["name", "q1", "q2", "q3", "qmore"], vote: ["ask", "opts"], qna: ["name"], rate: ["name", "stars"],
};
const BESIDE: Partial<Record<StepId, StepId>> = { range: "pool", q3s: "q3", many: "opts" };

/** 진행 줄(0~1). 맨 앞 「무엇을 만들까요?」와 맨 뒤 「어느 화면에 띄울까요?」까지 함께 센다. */
export function progressOf(kind: MakeKind, step: StepId | "where"): number {
  const all = PATHS[kind].length + 2;
  if (step === "where") return 1;
  return (PATHS[kind].indexOf(BESIDE[step] ?? step) + 2) / all;
}

export function nextStep(draft: Draft, step: StepId): StepId | "save" {
  if (step === "pool") return draft.pool === "lucky" ? "range" : "gifts";
  if (step === "range") return "gifts";
  if (step === "q2") return draft.cur.kind === "text" ? "q3s" : "q3";
  if (step === "q3" || step === "q3s") return "qmore";
  if (step === "opts" && draft.picks > 1) return "many";
  const path = PATHS[draft.kind];
  return path[path.indexOf(BESIDE[step] ?? step) + 1] ?? "save";
}
export function backStep(draft: Draft, step: StepId): StepId | "kind" {
  if (step === "range") return "pool";
  if (step === "gifts") return draft.pool === "lucky" ? "range" : "pool";
  if (step === "many") return "opts";
  if (step === "q3s") return "q2";
  // 두 번째 문제부터는 「문제를 더 넣을까요?」로 돌아간다.
  if (step === "q1" && draft.quizzes.length) return "qmore";
  const path = PATHS[draft.kind];
  return path[path.indexOf(BESIDE[step] ?? step) - 1] ?? "kind";
}

// ---- 적은 것이 맞는지 ----------------------------------------------------------------------------

const digits = (value: string) => (/^\d{1,7}$/.test(value) ? Number(value) : NaN);
const trimmed = (values: string[]) => values.map((value) => value.trim()).filter(Boolean);
const twice = (values: string[]) => new Set(values).size !== values.length;

/** 럭키번호를 나눠 줄 수 있는 확정 참가자 가운데 아직 번호가 없는 사람(server lucky.preassign-reviewed와 같은 기준). */
export function withoutNumber(workspace: Record<string, unknown>): string[] {
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item)) : []);
  const given = new Set(list(workspace.luckyNumbers).filter((item) => Number.isSafeInteger(item.number)).map((item) => String(item.participantId)));
  const people = list(workspace.participants).filter((person) => typeof person.id === "string" && person.id !== "");
  const seen = new Map<string, number>();
  for (const person of people) seen.set(String(person.id), (seen.get(String(person.id)) ?? 0) + 1);
  return people.filter((person) => String(person.status ?? "").toUpperCase() === "APPROVED" && person.erased !== true && (person.revoked == null || person.revoked === false) &&
    (person.cancelled == null || person.cancelled === false) && seen.get(String(person.id)) === 1 && !given.has(String(person.id))).map((person) => String(person.id));
}

export type Facts = { /** 번호를 이미 받은 사람 */ given: number; /** 번호를 새로 나눠 줄 사람 */ missing: number };

/** 이 질문에서 다음으로 넘어갈 수 없는 까닭. 넘어가도 되면 빈 문자열. */
export function issueOf(draft: Draft, step: StepId, facts: Facts = { given: 0, missing: 0 }): string {
  if (step === "name" && !draft.name.trim()) return draft.kind === "draw" || draft.kind === "quiz" || draft.kind === "wheel" ? "이름을 적어 주세요." : "제목을 적어 주세요.";
  if (step === "range") {
    const [from, to] = draft.range.map(digits);
    if (!(from >= 1) || !(to >= from) || to > 999999) return "시작 번호는 1보다 크고, 끝 번호는 시작 번호보다 커야 합니다.";
    const need = facts.given + facts.missing;
    if (to - from + 1 < need) return `번호를 받을 사람이 ${need}명입니다. 번호를 ${need}개보다 많게 정해 주세요.`;
  }
  if (step === "gifts") {
    if (draft.gifts.some((gift) => !(digits(gift.count) >= 1))) return "몇 명에게 줄지 숫자로 적어 주세요.";
    if (draft.gifts.reduce((sum, gift) => sum + digits(gift.count), 0) > 10000) return "모두 더해 10000명까지 뽑을 수 있습니다.";
  }
  if (step === "prizes") {
    const used = draft.prizes.filter((prize) => prize.label.trim() || prize.count);
    if (!used.length) return "경품을 하나 이상 적어 주세요.";
    if (used.some((prize) => !prize.label.trim())) return "경품 이름을 적어 주세요.";
    const bare = used.find((prize) => !prize.endless && !(digits(prize.count) >= 0 && digits(prize.count) <= 100000));
    if (bare) return `「${bare.label.trim()}」의 개수를 숫자로 적어 주세요.`;
    if (!draft.miss.trim() && used.every((prize) => !prize.endless && digits(prize.count) === 0)) return "경품 개수를 1개 이상 적어 주세요.";
  }
  if (step === "time" && draft.from && draft.to && draft.from >= draft.to) return "끝나는 시간은 시작하는 시간보다 늦어야 합니다.";
  if (step === "ask" && !draft.ask.trim()) return "질문을 적어 주세요.";
  if (step === "opts") {
    const options = trimmed(draft.options.map((option) => option.text));
    if (options.length < 2) return "보기를 2개 이상 적어 주세요.";
    if (twice(options)) return "같은 보기가 있습니다.";
    if (draft.picks > 1 && draft.options.some((option) => option.id && !option.text.trim())) return "이미 만든 보기는 비울 수 없습니다.";
  }
  if (step === "many") {
    const count = trimmed(draft.options.map((option) => option.text)).length;
    if (!(draft.picks >= 1) || draft.picks > Math.min(20, count)) return `1개부터 ${Math.min(20, count)}개까지 정할 수 있습니다.`;
  }
  if (step === "stars") {
    const stars = trimmed(draft.stars);
    if (!stars.length) return "질문을 하나 이상 적어 주세요.";
    if (twice(stars)) return "같은 질문이 있습니다.";
  }
  if (step === "q1" && !draft.cur.text.trim()) return "문제를 적어 주세요.";
  if (step === "q2") {
    const options = trimmed(draft.cur.options);
    if (options.length < 2) return "보기를 2개 이상 적어 주세요.";
    if (twice(options.map((option) => option.replace(/\s+/g, " ").toLowerCase()))) return "같은 보기가 있습니다.";
  }
  if (step === "q3s" && !trimmed(draft.cur.words).length) return "정답을 적어 주세요.";
  return "";
}

/** 지금 쓰던 문제를 목록에 넣는다(빈 보기는 빼고 정답 자리를 맞춘다). */
export function keepQuiz(draft: Draft, right = draft.cur.right): Draft {
  const { cur } = draft;
  const chosen = cur.options[right]?.trim() ?? "";
  const options = trimmed(cur.options);
  const done: QuizDraft = cur.kind === "choice"
    ? { ...cur, text: cur.text.trim(), options, right: Math.max(0, options.indexOf(chosen)) }
    : { ...cur, text: cur.text.trim(), words: trimmed(cur.words) };
  const quizzes = [...draft.quizzes];
  quizzes[Math.min(draft.at, quizzes.length)] = done;
  return { ...draft, quizzes, cur: blankQuiz(), at: quizzes.length };
}
export function quizAnswer(quiz: QuizDraft): string { return quiz.kind === "choice" ? quiz.options[quiz.right] ?? "" : quiz.words.join(", "); }

/** 적은 것이 하나도 없으면 묻지 않고 닫는다. */
export function touched(draft: Draft): boolean {
  return Boolean(draft.name.trim() && draft.kind !== "qna" && draft.kind !== "rate") || draft.gifts.some((gift) => gift.prize.trim()) || draft.prizes.some((prize) => prize.label.trim())
    || Boolean(draft.ask.trim()) || draft.options.some((option) => option.text.trim()) || draft.quizzes.length > 0 || Boolean(draft.cur.text.trim());
}

// ---- 저장: 보낼 명령 ------------------------------------------------------------------------------

export type SaveCall = { command: string; payload: Record<string, unknown> };

function tiersOf(draft: Draft): { quota: number; prizeTiers: Array<{ name: string; prize?: string; count: number }> } {
  const tiers = draft.gifts.map((gift, index) => ({ name: gift.name || `${index + 1}등`, ...(gift.prize.trim() ? { prize: gift.prize.trim() } : {}), count: Number(gift.count) }));
  // 낮은 등수부터 뽑는다: 서버는 앞에 적힌 등수부터 채운다.
  return { quota: tiers.reduce((sum, tier) => sum + tier.count, 0), prizeTiers: tiers.reverse() };
}

/** 번호 범위를 저장하고 번호가 없는 사람에게 나눠 주는 명령. 이미 그대로면 보내지 않는다. */
export function luckyCalls(draft: Draft, source: Pick<BoardSource, "lucky">, missing: string[]): SaveCall[] {
  const range = { min: Number(draft.range[0]), max: Number(draft.range[1]) };
  const same = range.min === source.lucky.min && range.max === source.lucky.max;
  return [
    ...(same ? [] : [{ command: "lucky.config.save-reviewed", payload: { ...range, expectedRange: { min: source.lucky.min, max: source.lucky.max } } }]),
    ...(missing.length ? [{ command: "lucky.preassign-range-reviewed", payload: { participantIds: missing.slice(0, 5000), expectedRange: range } }] : []),
  ];
}

export function prizeRows(draft: Draft, people: number): Array<Record<string, unknown>> {
  const used = draft.prizes.filter((prize) => prize.label.trim());
  const total = used.reduce((sum, prize) => sum + (prize.endless ? 0 : Number(prize.count)), 0);
  // 나오는 정도를 손으로 정해 둔 예전 룰렛만 그 값을 지킨다.
  const byHand = used.some((prize) => prize.weight !== null);
  const rows: Array<Record<string, unknown>> = used.map((prize) => ({ id: prize.id, label: prize.label.trim(), quantity: prize.endless ? null : Number(prize.count), noReward: prize.empty, ...(prize.weight !== null ? { weight: prize.weight } : prize.endless ? { weight: 1 } : {}) }));
  // 꽝은 경품을 받지 못할 사람 수만큼 나온다: 참가자 100명에 경품 10개면 열 번에 한 번꼴로 경품이 나온다.
  // 있던 자리를 지킨다: 돌린 사람이 있으면 서버가 순서를 바꾸지 못하게 한다.
  if (draft.miss.trim()) rows.splice(draft.missAt ?? rows.length, 0, { id: draft.missId, label: draft.miss.trim(), quantity: null, noReward: true, weight: (byHand ? draft.missWeight : null) ?? Math.max(1, people - total) });
  return rows;
}

function quizRow(quiz: QuizDraft): Record<string, unknown> {
  return quiz.kind === "choice"
    ? { title: quiz.text, quizKind: "choice", options: quiz.options, answer: quizAnswer(quiz) }
    : { title: quiz.text, quizKind: "text", answers: quiz.words };
}

/** 새로 만들 때 보낼 명령. 마지막 명령의 응답이 새 이벤트를 알려 준다(madeKey). */
export function createCalls(draft: Draft, source: BoardSource, facts: { people: number; missing: string[] }): SaveCall[] {
  if (draft.kind === "draw") {
    return [
      ...(draft.pool === "lucky" ? luckyCalls(draft, source, facts.missing) : []),
      {
        command: "draw.program.save", payload: {
          // 띄우기 전에는 참가자에게 보이지 않는다: 띄우기가 열고 공개한다.
          name: draft.name.trim(), newModule: true, status: "DRAFT", published: false, eligibility: "PERSON", overlap: "EVENT", ...tiersOf(draft),
          requireLuckyNumber: draft.pool === "lucky", ...(draft.pool === "enter" ? { requireEntry: true } : {}),
        },
      },
    ];
  }
  // 만들기만 한 룰렛은 「준비」다: 띄우기가 연다. 아직 없는 것이라 본 버전은 0이다.
  if (draft.kind === "wheel") return [{ command: "roulette.config.save-reviewed", payload: { create: true, expectedVersion: 0, name: draft.name.trim(), status: "DRAFT", prizes: prizeRows(draft, facts.people) } }];
  if (draft.kind === "quiz") return [{ command: "quiz.bulk.save", payload: { questions: draft.quizzes.map(quizRow), setTitle: draft.name.trim() } }];
  if (draft.kind === "vote") {
    const options = trimmed(draft.options.map((option) => option.text));
    if (draft.picks > 1) {
      return [
        ...options.map((name, index) => ({ command: "team.save", payload: { name, order: index + 1 } })),
        { command: "vote.config.save", payload: { title: draft.ask.trim().slice(0, 80), pickCount: draft.picks, status: "CLOSED", resultsPublished: false } },
      ];
    }
    return [{ command: "module.save", payload: { type: "poll", title: draft.ask.trim(), options, pollStyle: "bar", resultsAfterClose: true } }];
  }
  if (draft.kind === "qna") return [{ command: "module.save", payload: { type: "qa", title: draft.name.trim() } }];
  return [{ command: "module.save", payload: { type: "survey", title: draft.name.trim(), questions: trimmed(draft.stars) } }];
}

/** 만든 이벤트의 카드 키. */
export function madeKey(draft: Draft, data: Record<string, unknown>): string {
  const id = (value: unknown) => (typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string" ? (value as { id: string }).id : "");
  if (draft.kind === "draw") return `draw:${id(data.program)}`;
  if (draft.kind === "wheel") return `roulette:${typeof data.rouletteId === "string" ? data.rouletteId : ""}`;
  if (draft.kind === "quiz") return `quizSet:${id(data.quizSet)}`;
  if (draft.kind === "vote" && draft.picks > 1) return "teamVote";
  return `${draft.kind === "vote" ? "poll" : draft.kind === "qna" ? "qa" : "survey"}:${id(data.module)}`;
}
export function draftTitle(draft: Draft): string { return (draft.kind === "vote" ? draft.ask : draft.name).trim(); }

// ---- 고치기 --------------------------------------------------------------------------------------

export type EditLine = { step: StepId; label: string; value: string; /** 고칠 문제의 자리(퀴즈). */ at?: number; disabled?: boolean };

function giftsOf(program: BoardProgram): Draft["gifts"] {
  const rows = program.tiers.map((tier) => ({ name: tier.name, prize: tier.prize, count: String(tier.count) }));
  if (!rows.length) return [{ name: "", prize: "", count: String(program.quota || 1) }];
  const rank = (name: string) => (/^(\d+)등$/.exec(name) ? Number(/^(\d+)등$/.exec(name)?.[1]) : NaN);
  // 보일 때는 1등이 맨 위다. 이름이 「n등」이 아니면 뽑는 차례의 거꾸로.
  return rows.every((row) => Number.isFinite(rank(row.name))) ? rows.sort((a, b) => rank(a.name) - rank(b.name)).map((row) => ({ ...row, name: "" })) : rows.reverse();
}

/** 저장된 이벤트를 질문의 답으로 되돌린다. 질문으로 고칠 수 없는 것(직접 꾸민 화면·순위)은 null. */
export function draftOf(card: Pick<BoardCard, "key" | "kind">, source: BoardSource, id: () => string, local: (iso: string) => string = (iso) => iso): Draft | null {
  const target = card.key.slice(card.key.indexOf(":") + 1);
  const base = (kind: MakeKind) => blankDraft(kind, source, id);
  if (card.kind === "draw") {
    const program = source.drawPrograms.find((item) => item.id === target);
    if (!program) return null;
    return { ...base("draw"), name: program.name, pool: program.pool, gifts: giftsOf(program), groups: program.groups, firms: program.firms, company: program.company, repeat: program.overlap, show: program.revealBy ? "letters" : program.atOnce ? "all" : "one" };
  }
  const wheel = source.roulettes.find((item) => item.key === card.key);
  if (wheel) {
    const at = wheel.prizes.findIndex((prize) => prize.noReward && prize.quantity === null);
    const miss = wheel.prizes[at];
    return {
      ...base("wheel"), name: wheel.name || "룰렛", from: wheel.startsAt ? local(wheel.startsAt) : "", to: wheel.endsAt ? local(wheel.endsAt) : "",
      prizes: wheel.prizes.filter((prize) => prize !== miss).map((prize) => ({ id: prize.id, label: prize.label, count: prize.quantity === null ? "" : String(prize.quantity), endless: prize.quantity === null, weight: prize.weight, empty: prize.noReward })),
      miss: miss?.label ?? "", missId: miss?.id ?? id(), missWeight: miss?.weight ?? null, missAt: miss && at < wheel.prizes.length - 1 ? at : null,
    };
  }
  if (card.kind === "teamVote" && source.vote) return { ...base("vote"), ask: source.vote.title || "팀 투표", options: source.vote.teams.map((team) => ({ id: team.id, text: team.name })), picks: Math.max(2, source.vote.pickCount) };
  if (card.kind === "quiz") {
    const set = source.quizSets.find((item) => `quizSet:${item.id}` === card.key);
    const ids = set ? set.moduleIds : source.quizzes.map((quiz) => quiz.id);
    const quizzes = ids.flatMap((quizId) => source.quizzes.filter((quiz) => quiz.id === quizId)).map((quiz): QuizDraft => ({
      id: quiz.id, ...(quiz.answered ? { locked: true } : {}), text: quiz.title, kind: quiz.kind,
      options: quiz.kind === "choice" ? quiz.options : ["", "", "", ""], right: quiz.kind === "choice" ? quiz.options.indexOf(quiz.answers[0] ?? "") : -1, words: quiz.kind === "text" && quiz.answers.length ? quiz.answers : [""],
    }));
    return { ...base("quiz"), name: set?.title ?? "", quizzes, at: quizzes.length };
  }
  const module = source.modules.find((item) => item.id === target);
  if (!module) return null;
  if (card.kind === "poll") return { ...base("vote"), ask: module.title, options: module.options.map((text) => ({ text })), ranking: module.ranking, afterClose: module.afterClose };
  if (card.kind === "qa") return { ...base("qna"), name: module.title };
  if (card.kind === "survey") return { ...base("rate"), name: module.title, stars: module.questions };
  if (card.kind === "pick") return { ...base("qna"), name: module.title, pool: module.entry ? "enter" : "in" };
  return null;
}

export const POOL_WORDS: Record<Pool, string> = { in: "입장한 사람", lucky: "럭키번호를 받은 사람", enter: "응모한 사람" };
const REPEAT_WORDS: Record<Draft["repeat"], string> = { EVENT: "안 됩니다", PROGRAM: "다른 추첨에서는 됩니다", NONE: "됩니다" };
const SHOW_WORDS: Record<Draft["show"], string> = { one: "한 명씩", all: "한꺼번에", letters: "한 글자씩" };

const someOf = (names: string[], all: string, unit: string) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} 외 ${names.length - 3}${unit}` : names.join(", ") || all);

/** 「바꿀 것을 누르세요.」에 보일 줄. 뽑을 그룹·업체는 고를 것이 둘 이상이거나 이미 좁혀 둔 때만 나온다. */
export function editLines(card: Pick<BoardCard, "key" | "kind">, draft: Draft, choices: Partial<Pick<BoardSource, "groups" | "companies">> = {}): EditLine[] {
  const gifts = draft.gifts.map((gift, index) => `${gift.prize || gift.name || `${index + 1}등`} ${gift.count}명`).join(", ");
  if (card.kind === "draw") {
    return [
      { step: "name", label: "이름", value: draft.name }, { step: "pool", label: "누구 중에서", value: POOL_WORDS[draft.pool] },
      ...((choices.groups?.length ?? 0) > 1 || draft.groups.length ? [{ step: "groups" as const, label: "뽑을 그룹", value: someOf(draft.groups, "모든 그룹", "개") }] : []),
      ...((choices.companies?.length ?? 0) > 1 || draft.firms.length ? [{ step: "firms" as const, label: "뽑을 업체", value: someOf(draft.firms, "모든 업체", "곳") }] : []),
      { step: "gifts", label: "상품", value: gifts }, { step: "company", label: "업체별로 뽑기", value: draft.company ? "업체마다 뽑기" : "안 함" }, { step: "repeat", label: "한 사람이 두 번 당첨", value: REPEAT_WORDS[draft.repeat] },
      { step: "show", label: "당첨자 공개", value: SHOW_WORDS[draft.show] },
    ];
  }
  if (card.kind === "roulette") {
    const words = [...draft.prizes.map((prize) => `${prize.label}${prize.endless ? "" : ` ${prize.count}개`}`), ...(draft.miss ? [`꽝 「${draft.miss}」`] : [])];
    const time = (value: string) => { const [, month, day, clock] = /^\d{4}-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(value) ?? []; return `${Number(month)}월 ${Number(day)}일 ${clock}`; };
    return [{ step: "name", label: "이름", value: draft.name }, { step: "prizes", label: "경품", value: words.join(", ") }, { step: "time", label: "돌릴 수 있는 시간", value: draft.from || draft.to ? `${draft.from ? `${time(draft.from)}부터` : ""} ${draft.to ? `${time(draft.to)}까지` : ""}`.trim() : "룰렛을 열어 둔 동안" }];
  }
  if (card.kind === "quiz") {
    return [
      ...(card.key.startsWith("quizSet:") ? [{ step: "name" as const, label: "이름", value: draft.name }] : []),
      ...draft.quizzes.map((quiz, at) => ({ step: "q1" as const, label: `${at + 1}번 문제${quiz.locked ? " · 답을 받아 바꿀 수 없음" : ""}`, value: quiz.text, at, disabled: quiz.locked })),
    ];
  }
  if (card.kind === "poll" || card.kind === "teamVote") {
    const options = { step: "opts" as const, label: "보기", value: draft.options.map((option) => option.text).join(", ") };
    return card.kind === "teamVote"
      ? [{ step: "ask", label: "질문", value: draft.ask }, options, { step: "many", label: "한 사람이 고르는 개수", value: `${draft.picks}개` }]
      : [{ step: "ask", label: "질문", value: draft.ask }, options, { step: "order", label: "결과를 보이는 순서", value: draft.ranking ? "표가 많은 순서" : "보기 순서" }, { step: "when", label: "결과를 보이는 때", value: draft.afterClose ? "마감한 뒤" : "투표하는 동안에도" }];
  }
  if (card.kind === "survey") return [{ step: "name", label: "제목", value: draft.name }, { step: "stars", label: "별점 질문", value: draft.stars.join(", ") }];
  if (card.kind === "pick") return [{ step: "name", label: "이름", value: draft.name }, { step: "who", label: "누구 중에서", value: POOL_WORDS[draft.pool] }];
  return [{ step: "name", label: "제목", value: draft.name }];
}

/** 이미 진행해서 바꿀 수 없는 까닭과, 그래도 바꿀 수 있는 줄. why가 비어 있으면 모두 바꿀 수 있다. */
export function editLock(card: Pick<BoardCard, "key" | "kind">, source: BoardSource): { why: string; open: StepId[] } {
  const target = card.key.slice(card.key.indexOf(":") + 1);
  const shut = (why: string, open: StepId[] = []) => ({ why, open });
  if (card.kind === "draw") return shut(source.drawPrograms.find((item) => item.id === target)?.picks.length ? "이미 당첨자를 뽑아서 바꿀 수 없습니다." : "");
  if (card.kind === "quiz") return shut(source.quizLive?.active && (source.quizLive.setId ? `quizSet:${source.quizLive.setId}` : "quizAll") === card.key ? "지금 진행하고 있어서 바꿀 수 없습니다. 내린 뒤에 바꿔 주세요." : "");
  if (card.kind === "teamVote") return shut(source.vote?.voters ? "이미 투표한 사람이 있어서 질문만 바꿀 수 있습니다." : "", ["ask"]);
  if (card.kind === "roulette") return shut(source.roulettes.find((item) => item.key === card.key)?.spins ? "이미 돌린 사람이 있어서 이름, 개수, 시간만 바꿀 수 있습니다." : "", ["name", "prizes", "time"]);
  const module = source.modules.find((item) => item.id === target);
  if (module?.received) return shut(card.kind === "qa" ? "이미 받은 질문이 있어서 바꿀 수 없습니다." : "이미 받은 답이 있어서 바꿀 수 없습니다.");
  return shut(card.kind === "pick" && module?.lastDraw ? "이미 당첨자를 뽑아서 바꿀 수 없습니다." : "");
}

/** 고친 답 하나를 저장할 명령. */
export function editCalls(card: Pick<BoardCard, "key" | "kind">, step: StepId, draft: Draft, before: Draft, source: BoardSource, facts: { people: number; missing: string[] }, iso: (local: string) => string = (value) => value): SaveCall[] {
  const target = card.key.slice(card.key.indexOf(":") + 1);
  if (card.kind === "draw") {
    const program = source.drawPrograms.find((item) => item.id === target);
    const save = (payload: Record<string, unknown>): SaveCall => ({ command: "draw.program.save", payload: { id: target, ...payload } });
    if (step === "name") return [save({ name: draft.name.trim() })];
    if (step === "gifts") return [save(tiersOf(draft))];
    if (step === "groups") return [save({ eligibleGroups: draft.groups })];
    if (step === "firms") return [save({ eligibleCompanies: draft.firms })];
    if (step === "company") return [save({ eligibility: draft.company ? "COMPANY" : "PERSON", ...(draft.company ? { revealBy: null } : {}) })];
    if (step === "repeat") return [save({ overlap: draft.repeat })];
    if (step === "show") return [save(draft.show === "letters" ? { atOnce: false, revealBy: draft.pool === "lucky" ? "number" : "name", revealCells: null } : { atOnce: draft.show === "all", revealBy: null })];
    if (step === "pool" || step === "range") {
      // 응모를 받는 추첨은 참가자 화면에 「응모」 버튼이 있는 프로그램이어야 한다: 무대 프로그램의 방식을 먼저 바꾼다.
      const entry = draft.pool === "enter";
      const turn: SaveCall[] = program?.moduleId && entry !== (before.pool === "enter") ? [{ command: "module.save", payload: { type: "draw", id: program.moduleId, title: draft.name.trim(), entryMode: entry ? "ENTRY" : "PRESENT" } }] : [];
      const letters = draft.show === "letters" ? { revealBy: draft.pool === "lucky" ? "number" : "name", revealCells: null } : {};
      const pool = { requireLuckyNumber: draft.pool === "lucky", requireEntry: entry, ...letters };
      return [...(draft.pool === "lucky" ? luckyCalls(draft, source, facts.missing) : []), ...(entry ? [...turn, save(pool)] : [save(pool), ...turn])];
    }
    return [];
  }
  if (card.kind === "roulette") {
    const wheel = source.roulettes.find((item) => item.key === card.key);
    if (!wheel) return [];
    const change = step === "name" ? { name: draft.name.trim() } : step === "time" ? { startsAt: draft.from ? iso(draft.from) : "", endsAt: draft.to ? iso(draft.to) : "" } : { prizes: prizeRows(draft, facts.people) };
    return [{ command: "roulette.config.save-reviewed", payload: { ...wheel.target, ...change } }];
  }
  if (card.kind === "teamVote") {
    if (step !== "opts") return [{ command: "vote.config.save", payload: step === "many" ? { pickCount: draft.picks } : { title: draft.ask.trim().slice(0, 80) } }];
    return draft.options.flatMap((option, index): SaveCall[] => {
      const name = option.text.trim();
      const old = option.id ? before.options.find((item) => item.id === option.id) : undefined;
      return !name || old?.text === name ? [] : [{ command: "team.save", payload: { ...(option.id ? { id: option.id } : {}), name, order: index + 1 } }];
    });
  }
  if (card.kind === "quiz") {
    const setId = card.key.startsWith("quizSet:") ? target : null;
    const same = (quiz: QuizDraft) => { const old = before.quizzes.find((item) => item.id === quiz.id); return Boolean(old && JSON.stringify(quizRow(old)) === JSON.stringify(quizRow(quiz))); };
    return [{
      command: "quiz.edit.save", payload: {
        ...(setId ? { id: setId, title: draft.name.trim() } : {}),
        expected: { ...(setId ? { title: before.name } : {}), modules: before.quizzes.map((quiz) => ({ id: quiz.id, contentVersion: source.quizzes.find((item) => item.id === quiz.id)?.version ?? 0 })) },
        questions: draft.quizzes.map((quiz) => (quiz.id && (quiz.locked || same(quiz)) ? { id: quiz.id, keep: true } : { ...(quiz.id ? { id: quiz.id } : {}), ...quizRow(quiz) })),
      },
    }];
  }
  const module = source.modules.find((item) => item.id === target);
  if (!module) return [];
  const save = (payload: Record<string, unknown>): SaveCall[] => [{ command: "module.save", payload: { type: module.type, id: target, expectedContentVersion: module.version, ...payload } }];
  if (card.kind === "poll") return save({ title: draft.ask.trim(), options: trimmed(draft.options.map((option) => option.text)), pollStyle: draft.ranking ? "ranking" : "bar", resultsAfterClose: draft.afterClose });
  if (card.kind === "survey") return save({ title: draft.name.trim(), questions: trimmed(draft.stars) });
  if (card.kind === "pick") return save({ title: draft.name.trim(), entryMode: draft.pool === "enter" ? "ENTRY" : "PRESENT" });
  return save({ title: draft.name.trim() });
}
