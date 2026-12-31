// 이벤트 진행의 순수 모델: 만든 이벤트를 카드로 모으고(제목·한 줄·상태), 고른 화면들(TV·참가자 휴대폰)에 띄울 때 보낼 명령의 차례와
// 내리기·지우기가 보낼 명령을 고른다. 띄운 뒤에 보일 말과 버튼은 run-view.ts가 정한다. 서버·화면을 부르지 않는다.
// (테스트가 이 파일을 그대로 불러오므로 실행 시점 import는 두지 않는다.)

export type CardKind = "draw" | "pick" | "poll" | "quiz" | "rank" | "qa" | "survey" | "scene" | "roulette" | "lucky" | "teamVote";
/** 아직 안 띄움 · 진행 중(화면에는 없음) · 화면에 나오는 중 · 끝남 */
export type CardState = "ready" | "live" | "onAir" | "done";
/** 카드 키: 무대 추첨 `draw:<id>`, 퀴즈 `quizSet:<id>`, 룰렛 `roulette:<id>`(예전부터 있던 하나는 `roulette`), 모듈 `poll:<id>` …, 행사에 하나뿐인 것은 고정 키(teamVote · lucky · quizRank). */
export type BoardCard = {
  key: string; kind: CardKind; title: string;
  /** 제목 아래 한 줄(「입장한 사람 중 3명」 「투표 · 보기 4개」). 끝난 것은 「끝남 · …」. */
  detail: string;
  /** 진행 중일 때 덧붙일 짧은 말(「2번째 문제」 「12명 투표」). 없으면 빈 문자열. */
  now: string;
  state: CardState;
  /** TV에 띄울 수 있는지, 참가자 휴대폰에 바로 띄울 수 있는지(attendee.spotlight.set). */
  tv: boolean; phones: boolean;
};

/** 뽑는 대상: 지금 행사장에 있는 사람 · 그중 럭키번호를 받은 사람 · 응모한 사람. */
export type Pool = "in" | "lucky" | "enter";
export type BoardTier = { name: string; prize: string; count: number };
/** 뽑힌 한 사람. index는 당첨 기록에서의 자리(draw.program.cancel-winner의 winnerIndex). */
export type BoardPick = { index: number; name: string; tier: string; cancelled: boolean };
export type BoardReveal = { outcomeId: string; by: "name" | "number"; revealed: number; values: string[] };

export type BoardProgram = {
  id: string; name: string; moduleId: string; status: string; revision: number;
  quota: number; /** 취소하지 않은 당첨 수. */ winners: number;
  pool: Pool; /** 업체마다 뽑는 추첨. */ company: boolean;
  overlap: "EVENT" | "PROGRAM" | "NONE"; atOnce: boolean;
  /** 이 그룹·이 업체에서만 뽑는다. 비어 있으면 모두. */ groups: string[]; firms: string[];
  /** 좁혀 둔 추첨이면 「입장한 사람」 앞에 붙는 말(「VIP」 그룹에서 ). */ limit: string;
  revealBy: "name" | "number" | null; revealCells: number | null;
  /** 뽑는 차례대로(먼저 뽑는 등수가 앞). 등수를 쓰지 않는 추첨은 빈 목록. */
  tiers: BoardTier[]; picks: BoardPick[];
  /** 지금 뽑을 수 있는 사람(업체) 수. 서버가 센 값이고 모르면 null. */
  eligible: number | null;
  /** 응모한 사람 중에서 뽑는 추첨: 지금 응모를 받는 중인지와 응모 수. */
  entryOpen: boolean; entries: number;
  /** 한 칸씩 공개하는 중인 결과. */
  reveal: BoardReveal | null;
  /** 가장 최근 공개한 결과(결과를 다시 띄울 때). */
  lastDrawId: string;
};
export type BoardModule = {
  id: string; type: "draw" | "qa" | "survey" | "poll"; title: string; status: string; published: boolean; version: number;
  /** 간단 추첨: 응모형이면 true. */ entry: boolean;
  /** 간단 추첨: 응모 수. */ entries: number;
  /** 간단 추첨: 가장 최근 결과. */ lastDraw: { id: string; published: boolean; names: string[] } | null;
  /** 투표 보기. */ options: string[];
  /** 투표를 표가 많은 순서로 보인다. */ ranking: boolean;
  /** 결과를 마감한 뒤에만 보인다. */ afterClose: boolean;
  /** 만족도 질문. */ questions: string[];
  /** 받은 답(투표·만족도) 또는 질문(Q&A) 수. */ received: number;
};
export type BoardQuiz = {
  id: string; title: string; status: string; revealed: boolean; version: number;
  kind: "choice" | "text"; options: string[]; answers: string[];
  /** 받은 답 수와 그중 맞은 수. */ answered: number; correct: number;
  /** 주관식: 사람들이 적은 답을 같은 것끼리 묶어 많은 순서로. */ written: WrittenAnswer[];
};
/** 똑같이 적고 똑같이 채점된 답. byHand = 운영자가 맞고 틀림을 바꾼 것. auto = 낼 때의 자동 채점. */
export type WrittenAnswer = { key: string; text: string; right: boolean; byHand: boolean; auto: boolean; responses: { responseId: string; expectedGradeVersion: number }[] };
export type BoardQuestion = { id: string; moduleId: string; text: string; name: string; answer: string; approved: boolean; likes: number; /** 참가자가 고쳐 보내 확인을 기다리는 내용. */ edit: { id: string; text: string } | null };
export type QuizLive = { active: boolean; moduleIds: string[]; index: number; phase: string; revision: number; setId?: string };
/** 지금 행사 대형 화면 모습(서버 display와 같은 칸). */
export type BoardDisplay = { type: string; moduleId: string; noticeId: string; /** 둘 이상 띄운 때만. */ noticeIds?: string[]; drawId: string; programId: string; sceneId: string; at: string; hidden: boolean; /** 퀴즈 하나의 순위를 띄운 때만. */ setId?: string; /** 더 만든 룰렛을 띄운 때만. */ rouletteId?: string };
/** TV 한 대에서 이 모델이 보는 것. display = 띄운 이벤트, quiz = 퀴즈 진행을 따라 보이는 중, follow = 행사 대형 화면과 같은 화면. */
export type BoardScreen = { id: string; name: string; revision: number; display: Record<string, unknown> | null; quiz: boolean; follow: boolean };
/** 참가자 휴대폰에 지금 띄운 것(서버 attendeeSpotlight). */
export type BoardSpotlight = { kind: string; moduleId: string; rouletteId: string };
export type BoardRoulette = {
  /** 카드 키: 예전부터 있던 하나는 `roulette`, 더 만든 것은 `roulette:<id>`(server/roulette-wheels.js). */ key: string;
  /** TV·휴대폰이 이 룰렛을 가리키는 값. 예전부터 있던 것은 빈 글자다. */ id: string; name: string;
  /** 이 룰렛을 바꾸는 명령에 늘 함께 보낼 것: 어느 룰렛인지와 본 버전. */ target: { id?: string; expectedVersion: number };
  status: "DRAFT" | "OPEN" | "CLOSED"; spins: number;
  prizes: Array<{ id: string; label: string; quantity: number | null; weight: number | null; noReward: boolean; won: number }>;
  startsAt: string; endsAt: string;
};
export type BoardVote = {
  title: string; status: "DRAFT" | "OPEN" | "CLOSED"; pickCount: number; voters: number; resultsPublished: boolean;
  teams: Array<{ id: string; name: string; votes: number }>;
};

export type BoardSource = {
  drawPrograms: BoardProgram[];
  /** 투표·Q&A·만족도·간단 추첨(무대 추첨에 연결된 것은 빼고). */
  modules: BoardModule[];
  quizSets: Array<{ id: string; title: string; moduleIds: string[] }>;
  quizzes: BoardQuiz[];
  /** 서버 퀴즈 순위(server/quiz-score.js)에 줄 선 사람 수. 0이면 아직 띄울 순위가 없다. */
  quizRankCount: number;
  questions: BoardQuestion[];
  /** 응답 내려받기(신원 없이 내용만). */
  responses: Array<{ moduleId: string; answer: string; ratings: Record<string, unknown> }>;
  scenes: Array<{ id: string; title: string; revision: number }>;
  /** 만든 룰렛 전부. */ roulettes: BoardRoulette[];
  vote: BoardVote | null;
  lucky: { min: number; max: number; given: number };
  /** 지금 행사장에 있는 확정 참가자 수(「누구 중에서 뽑을까요?」의 지금 n명). */
  inside: number;
  /** 추첨 대상을 좁힐 때 고를 그룹과 업체. */ groups: string[]; companies: string[];
  /** 장면 만들기 화면이 쓰는 전체 값. */
  sceneRaw: unknown;
  logoFileId: string;
  venueName: string;
  /** 아직 열지 않은(참가자에게 공개 전) 추첨·투표 모듈. 띄우기가 먼저 연다. */
  closedModules: string[];
  display: BoardDisplay;
  quizLive: QuizLive | null;
  spotlight: BoardSpotlight | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.flatMap((entry) => { const item = record(entry); return item ? [item] : []; }) : [];
}
function text(value: unknown): string { return typeof value === "string" ? value : ""; }
function keys(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }
function whole(value: unknown): number { return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0; }

export function parseQuizLive(value: unknown): QuizLive | null {
  const item = record(value);
  if (!item || typeof item.phase !== "string") return null;
  return {
    active: item.active === true,
    moduleIds: keys(item.moduleIds),
    index: Number.isSafeInteger(item.index) ? Number(item.index) : 0,
    phase: item.phase,
    revision: whole(item.revision),
    ...(typeof item.setId === "string" && item.setId ? { setId: item.setId } : {}),
  };
}

export function parseDisplay(value: unknown): BoardDisplay {
  const display = record(value);
  return {
    type: text(display?.type) || "idle", moduleId: text(display?.moduleId), noticeId: text(display?.noticeId), drawId: text(display?.drawId),
    programId: text(display?.programId), sceneId: text(display?.sceneId), at: text(display?.at), hidden: display?.hidden === true,
    ...(text(display?.setId) ? { setId: text(display?.setId) } : {}), ...(text(display?.rouletteId) ? { rouletteId: text(display?.rouletteId) } : {}), ...(Array.isArray(display?.noticeIds) ? { noticeIds: keys(display.noticeIds) } : {}),
  };
}

export function parseSpotlight(value: unknown): BoardSpotlight | null {
  const item = record(value);
  return item && typeof item.kind === "string" && item.kind ? { kind: item.kind, moduleId: text(item.moduleId), rouletteId: text(item.rouletteId) } : null;
}

function countBy(items: Record<string, unknown>[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) { const id = text(item.moduleId); if (id) counts[id] = (counts[id] ?? 0) + 1; }
  return counts;
}

function limitWords(groups: string[], firms: string[]): string {
  if (groups.length && firms.length) return "고른 그룹과 업체에서 ";
  if (groups.length) return groups.length === 1 ? `「${groups[0]}」 그룹에서 ` : `고른 그룹 ${groups.length}개에서 `;
  return firms.length === 1 ? `「${firms[0]}」에서 ` : firms.length ? `고른 업체 ${firms.length}곳에서 ` : "";
}

function programsOf(workspace: Record<string, unknown>, modules: Record<string, unknown>[], entries: Record<string, number>): BoardProgram[] {
  return rows(workspace.drawPrograms).flatMap((item): BoardProgram[] => {
    const id = text(item.id);
    if (!id) return [];
    const module = modules.find((entry) => entry.id === item.moduleId);
    const history = rows(module?.drawHistory).filter((entry) => entry.programId === id);
    const pending = history.find((entry) => { const state = record(entry.reveal); return state !== null && keys(state.values).length > 0 && whole(state.revealed) < keys(state.values).length; });
    const state = record(pending?.reveal);
    const picks = rows(item.winners).map((winner, index): BoardPick => ({
      index, name: text(winner.name) || text(winner.company), tier: text(winner.tier),
      // 서버는 취소를 { at, reason } 모양으로 적는다.
      cancelled: Boolean(winner.cancelled),
    }));
    return [{
      id, name: text(item.name), moduleId: text(item.moduleId), status: text(item.status) || "DRAFT", revision: whole(item.revision),
      quota: whole(item.quota), winners: picks.filter((pick) => !pick.cancelled).length,
      pool: item.requireEntry === true ? "enter" : item.requireLuckyNumber === true ? "lucky" : "in",
      company: item.eligibility === "COMPANY",
      overlap: item.overlap === "PROGRAM" || item.overlap === "NONE" ? item.overlap : "EVENT",
      atOnce: item.atOnce === true, groups: keys(item.eligibleGroups), firms: keys(item.eligibleCompanies), limit: limitWords(keys(item.eligibleGroups), keys(item.eligibleCompanies)),
      revealBy: item.revealBy === "name" || item.revealBy === "number" ? item.revealBy : null,
      revealCells: Number.isSafeInteger(item.revealCells) ? Number(item.revealCells) : null,
      tiers: rows(item.prizeTiers).map((tier) => ({ name: text(tier.name), prize: text(tier.prize), count: whole(tier.count) })),
      picks,
      eligible: Number.isSafeInteger(item.eligibleCount) ? Number(item.eligibleCount) : null,
      entryOpen: item.requireEntry === true && module?.status === "OPEN" && module?.published === true,
      entries: entries[text(item.moduleId)] ?? 0,
      reveal: pending && state ? { outcomeId: text(pending.id), by: state.by === "name" ? "name" : "number", revealed: whole(state.revealed), values: keys(state.values) } : null,
      lastDrawId: text(history.find((entry) => entry.published === true)?.id),
    }];
  });
}

function modulesOf(workspace: Record<string, unknown>, modules: Record<string, unknown>[], responses: Record<string, number>, entries: Record<string, number>): BoardModule[] {
  // 무대 추첨에 연결된 간단 추첨은 그 추첨 카드(draw:)가 진행하므로 따로 올리지 않는다.
  const linked = new Set(rows(workspace.drawPrograms).map((item) => text(item.moduleId)).filter(Boolean));
  const asked = countBy(rows(workspace.questions));
  return modules.flatMap((item): BoardModule[] => {
    const id = text(item.id);
    const type = item.type;
    if (!id || (type !== "draw" && type !== "qa" && type !== "survey" && type !== "poll") || (type === "draw" && linked.has(id))) return [];
    const last = rows(item.drawHistory)[0];
    return [{
      id, type, title: text(item.title), status: text(item.status) || "DRAFT", published: item.published === true, version: whole(item.contentVersion),
      entry: item.entryMode === "ENTRY", entries: entries[id] ?? 0,
      lastDraw: last && text(last.id) ? { id: text(last.id), published: last.published === true, names: rows(last.winners).map((winner) => text(winner.name)).filter(Boolean) } : null,
      options: keys(item.options), ranking: item.pollStyle === "ranking", afterClose: item.resultsAfterClose === true, questions: keys(item.questions),
      received: type === "qa" ? asked[id] ?? 0 : responses[id] ?? 0,
    }];
  });
}

const wheelKey = (id: string) => (id ? `roulette:${id}` : "roulette");
/** 예전부터 있던 룰렛(rouletteConfig)과 더 만든 룰렛(roulettes). 나온 결과는 한 곳에 모여 있고 rouletteId로 가른다(server/roulette-wheels.js). */
function roulettesOf(workspace: Record<string, unknown>): BoardRoulette[] {
  const first = record(workspace.rouletteConfig);
  const spun = rows(workspace.rouletteResults);
  return [
    ...(first ? [{ id: "", version: whole(workspace.rouletteConfigVersion), config: first }] : []),
    ...rows(workspace.roulettes).filter((item) => text(item.id)).map((item) => ({ id: text(item.id), version: whole(item.version), config: item })),
  ].flatMap(({ id, version, config }): BoardRoulette[] => {
    const results = spun.filter((result) => text(result.rouletteId) === id);
    const prizes = rows(config.prizes);
    if (!prizes.length && !results.length) return [];
    return [{
      key: wheelKey(id), id, name: text(config.name), target: { ...(id ? { id } : {}), expectedVersion: version }, spins: results.length,
      // 룰렛은 처음 열기 전에도 CLOSED로 저장돼 있을 수 있다: 아무도 돌리지 않았으면 아직 준비 중이다.
      status: config.status === "OPEN" ? "OPEN" : config.status === "CLOSED" && results.length ? "CLOSED" : "DRAFT",
      prizes: prizes.map((prize) => ({
        id: text(prize.id), label: text(prize.label), quantity: Number.isSafeInteger(prize.quantity) ? Number(prize.quantity) : null,
        weight: Number.isSafeInteger(prize.weight) ? Number(prize.weight) : null, noReward: prize.noReward === true,
        won: results.filter((result) => result.prizeId === prize.id).length,
      })),
      startsAt: text(config.startsAt), endsAt: text(config.endsAt),
    }];
  });
}

function voteOf(workspace: Record<string, unknown>): BoardVote | null {
  const teams = rows(workspace.teams).filter((team) => text(team.id));
  const votes = rows(workspace.votes).filter((vote) => Array.isArray(vote.picks));
  if (!teams.length && !votes.length) return null;
  const config = record(workspace.voteConfig);
  const published = config?.resultsPublished === true;
  return {
    title: text(config?.title), status: config?.status === "OPEN" ? "OPEN" : votes.length || published ? "CLOSED" : "DRAFT",
    pickCount: whole(config?.pickCount) || 5, voters: votes.length, resultsPublished: published,
    teams: teams.map((team) => ({ id: text(team.id), name: text(team.name), votes: votes.filter((vote) => rows(vote.picks).some((pick) => pick.teamId === team.id)).length })),
  };
}

/** 답이 맞았는지: 운영자 채점 → 낼 때의 자동 채점. 둘 다 없으면 정답 글자와 같은지만 본다(server/quiz-answer.js와 같은 차례). */
function rightAnswer(response: Record<string, unknown>, answers: string[]): boolean {
  if (response.manualGrade === "CORRECT" || response.manualGrade === "INCORRECT") return response.manualGrade === "CORRECT";
  if (typeof response.autoGrade === "boolean") return response.autoGrade;
  return answers.includes(text(response.answer));
}

/** 주관식 답을 같은 글자끼리 묶는다. 자동 채점과 다르게 바꾼 것은 따로 둔다: 한 번 누르면 묶음 전체가 바뀐다. */
function writtenAnswers(responses: Record<string, unknown>[], answers: string[]): WrittenAnswer[] {
  const groups = new Map<string, WrittenAnswer>();
  for (const response of responses) {
    const words = text(response.answer).trim();
    const right = rightAnswer(response, answers);
    const byHand = response.manualGrade === "CORRECT" || response.manualGrade === "INCORRECT";
    const auto = rightAnswer({ ...response, manualGrade: null }, answers);
    const key = JSON.stringify([words, right, byHand, auto]);
    const group = groups.get(key) ?? { key, text: words, right, byHand, auto, responses: [] };
    group.responses.push({ responseId: text(response.id), expectedGradeVersion: whole(response.gradeVersion) });
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.responses.length - a.responses.length || a.text.localeCompare(b.text, "ko"));
}
const GRADE_MAX = 1000;
/** 그 답을 적은 사람 모두를 맞음(틀림)으로 바꾼다. 자동 채점과 같아지면 직접 바꾼 표시를 지운다. */
export function gradeSteps(quizId: string, written: WrittenAnswer): Step[] {
  const right = !written.right;
  const parts = Array.from({ length: Math.ceil(written.responses.length / GRADE_MAX) }, (_, index) => written.responses.slice(index * GRADE_MAX, (index + 1) * GRADE_MAX));
  return parts.map((responses) => ({ command: "response.grade", payload: { moduleId: quizId, grade: right === written.auto ? "AUTO" : right ? "CORRECT" : "INCORRECT", responses } }));
}

export function parseBoardSource(bootstrap: Record<string, unknown>, eventId: string): BoardSource | null {
  const workspace = record(record(bootstrap.workspaces)?.[eventId]);
  if (!workspace) return null;
  const modules = rows(workspace.modules);
  const responses = rows(workspace.responses);
  const responseCounts = countBy(responses);
  const entries = countBy(rows(workspace.drawEntries));
  const lucky = record(workspace.luckyConfig);
  const ranking = record(workspace.quizRanking)?.rows;
  return {
    drawPrograms: programsOf(workspace, modules, entries),
    modules: modulesOf(workspace, modules, responseCounts, entries),
    quizSets: rows(workspace.quizSets).flatMap((item) => (text(item.id) ? [{ id: text(item.id), title: text(item.title), moduleIds: keys(item.moduleIds) }] : [])),
    quizzes: modules.filter((item) => item.type === "quiz" && text(item.id)).sort((a, b) => (Number(a.order) || 1e9) - (Number(b.order) || 1e9)).map((item): BoardQuiz => {
      const id = text(item.id);
      const answers = Array.isArray(item.answers) ? keys(item.answers) : text(item.answer) ? [text(item.answer)] : [];
      return {
        id, title: text(item.title), status: text(item.status) || "DRAFT", revealed: item.revealed === true, version: whole(item.contentVersion),
        kind: item.quizKind === "choice" ? "choice" : "text", options: item.quizKind === "choice" ? keys(item.options) : [], answers,
        answered: responseCounts[id] ?? 0, correct: responses.filter((response) => response.moduleId === id && rightAnswer(response, answers)).length,
        written: item.quizKind === "choice" ? [] : writtenAnswers(responses.filter((response) => response.moduleId === id && text(response.id)), answers),
      };
    }),
    quizRankCount: Array.isArray(ranking) ? ranking.length : 0,
    questions: rows(workspace.questions).flatMap((item) => (text(item.id) ? [{ id: text(item.id), moduleId: text(item.moduleId), text: text(item.text), name: text(item.name), answer: text(item.answer), approved: item.approved === true, likes: Array.isArray(item.likes) ? item.likes.length : 0, edit: item.approved === true && text(record(item.pendingEdit)?.id) ? { id: text(record(item.pendingEdit)?.id), text: text(record(item.pendingEdit)?.text) } : null }] : [])),
    responses: responses.map((item) => ({ moduleId: text(item.moduleId), answer: text(item.answer), ratings: record(item.ratings) ?? {} })),
    scenes: rows(workspace.screenScenes).flatMap((item) => (text(item.id) ? [{ id: text(item.id), title: text(item.title), revision: whole(item.revision) }] : [])),
    roulettes: roulettesOf(workspace),
    vote: voteOf(workspace),
    lucky: { min: whole(lucky?.min) || 1, max: whole(lucky?.max) || 900, given: rows(workspace.luckyNumbers).filter((item) => text(item.participantId) && Number.isSafeInteger(item.number)).length },
    inside: rows(workspace.participants).filter((person) => person.inside === true && person.erased !== true && person.revoked !== true && person.cancelled !== true && text(person.status).toUpperCase() === "APPROVED").length,
    groups: [...new Set([...keys(workspace.groups), ...rows(workspace.participants).map((person) => text(person.group)).filter(Boolean)])],
    companies: [...new Set(rows(workspace.participants).filter((person) => text(person.status).toUpperCase() === "APPROVED").map((person) => text(person.company)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko")),
    sceneRaw: workspace.screenScenes,
    logoFileId: text(record(record(record(workspace.liveStyle)?.default)?.logo)?.fileId) || text(record(record(workspace.branding)?.logo)?.fileId),
    venueName: text(record(workspace.venue)?.name),
    closedModules: modules.filter((item) => (item.type === "draw" || item.type === "poll") && text(item.id) && (item.published !== true || item.status === "DRAFT")).map((item) => text(item.id)),
    display: parseDisplay(workspace.display),
    quizLive: parseQuizLive(workspace.quizLive),
    spotlight: parseSpotlight(workspace.attendeeSpotlight),
  };
}

// ---- 어디에 나오는지 ---------------------------------------------------------------------------

export function idOf(key: string): string { return key.slice(key.indexOf(":") + 1); }
type CardRef = Pick<BoardCard, "key" | "kind">;
/** 이 카드의 룰렛. 룰렛 카드가 아니면 null. */
export function wheelOf(card: CardRef, source: Pick<BoardSource, "roulettes">): BoardRoulette | null {
  return source.roulettes.find((wheel) => wheel.key === card.key) ?? null;
}
function programOf(card: CardRef, source: BoardSource): BoardProgram | null {
  return card.kind === "draw" ? source.drawPrograms.find((item) => item.id === idOf(card.key)) ?? null : null;
}

/** 화면 하나(행사 대형 화면 또는 TV에 띄운 이벤트)가 이 카드를 보이고 있는지. */
export function displayShows(card: CardRef, display: Record<string, unknown> | BoardDisplay | null, source: BoardSource): boolean {
  if (!display) return false;
  const type = text(display.type);
  const id = idOf(card.key);
  if (card.kind === "scene") return type === "scene" && text(display.sceneId) === id;
  // 퀴즈를 진행하다 띄운 순위는 그 퀴즈의 것이고, 「퀴즈 전체 순위」 카드는 행사 전체의 것이다.
  if (card.kind === "rank") return type === "quizrank" && !text(display.setId);
  if (card.kind === "quiz") return type === "quizrank" && card.key === `quizSet:${text(display.setId)}`;
  if (card.kind === "poll" || card.kind === "qa" || card.kind === "survey") return type === card.kind && text(display.moduleId) === id;
  if (card.kind === "roulette") return type === "roulette" && wheelKey(text(display.rouletteId)) === card.key;
  if (card.kind === "teamVote") return type === "vote";
  if (card.kind === "pick") return type === "draw" && text(display.moduleId) === id;
  if (card.kind === "draw") {
    if (type !== "draw") return false;
    if (text(display.programId)) return text(display.programId) === id;
    return text(display.moduleId) !== "" && text(display.moduleId) === programOf(card, source)?.moduleId;
  }
  return false;
}

export function quizKeyOf(live: QuizLive | null): string | null {
  if (!live || !live.active) return null;
  return live.setId ? `quizSet:${live.setId}` : "quizAll";
}

/** 행사 대형 화면이 이 카드를 보이고 있는지(진행 중인 퀴즈는 퀴즈 장면, 그 퀴즈의 순위도 포함). */
export function mainShows(card: CardRef, source: BoardSource): boolean {
  if (card.kind === "quiz" && quizKeyOf(source.quizLive) === card.key && source.display.type === "quiz") return true;
  return displayShows(card, source.display, source);
}

/** 이 카드를 따로 띄운 TV의 id(행사 대형 화면을 따라가는 TV는 빼고). */
function pinnedOn(card: CardRef, screens: BoardScreen[], source: BoardSource): string[] {
  return screens.filter((screen) => (card.kind === "quiz" && screen.quiz && quizKeyOf(source.quizLive) === card.key) || displayShows(card, screen.display, source)).map((screen) => screen.id);
}

/** 지금 이 카드를 보이는 TV의 id. 행사 대형 화면과 같은 화면을 보이는 TV도 포함한다. */
export function screensShowing(card: CardRef, screens: BoardScreen[], source: BoardSource): string[] {
  const pinned = new Set(pinnedOn(card, screens, source));
  const followed = mainShows(card, source);
  return screens.filter((screen) => pinned.has(screen.id) || (screen.follow && followed)).map((screen) => screen.id);
}

/** 이 카드를 참가자 휴대폰에 띄울 때 보낼 attendee.spotlight.set 입력. 휴대폰에 띄울 수 없으면 null. */
export function spotlightOf(card: CardRef, source: BoardSource): Record<string, unknown> | null {
  const id = idOf(card.key);
  if (card.kind === "poll" || card.kind === "qa" || card.kind === "survey" || card.kind === "pick") return { kind: "module", moduleId: id };
  if (card.kind === "quiz") return { kind: "quiz" };
  if (card.kind === "draw") { const program = programOf(card, source); return program?.moduleId ? { kind: "module", moduleId: program.moduleId } : null; }
  if (card.kind === "roulette") { const wheel = wheelOf(card, source); return wheel ? { kind: "roulette", ...(wheel.id ? { rouletteId: wheel.id } : {}) } : null; }
  if (card.kind === "teamVote") return { kind: "vote" };
  if (card.kind === "lucky") return { kind: "lucky" };
  return null;
}

/** 참가자 휴대폰이 지금 이 카드를 띄우고 있는지. */
export function phonesShow(card: CardRef, source: BoardSource): boolean {
  const spot = source.spotlight;
  const mine = spotlightOf(card, source);
  if (!spot || !mine || spot.kind !== mine.kind) return false;
  // 휴대폰의 퀴즈 알림은 지금 진행 중인 퀴즈의 것이다(다른 퀴즈 카드나 끝난 퀴즈의 것이 아니다).
  if (card.kind === "quiz") return quizKeyOf(source.quizLive) === card.key;
  // 끝낸 룰렛과 결과 없이 마감한 투표는 서버가 휴대폰에 싣지 않는다(server/public-events.js publicSpotlight와 같은 조건).
  if (card.kind === "roulette") return spot.rouletteId === text(mine.rouletteId) && wheelOf(card, source)?.status === "OPEN";
  if (card.kind === "teamVote") return source.vote?.status === "OPEN" || source.vote?.resultsPublished === true;
  return mine.kind !== "module" || spot.moduleId === mine.moduleId;
}

// ---- 카드 -------------------------------------------------------------------------------------

function moduleState(module: BoardModule): CardState {
  if (module.status === "OPEN" && module.published) return "live";
  if (module.status === "CLOSED") return module.type === "draw" && !module.lastDraw?.published ? "live" : "done";
  return "ready";
}

/** 서버가 당첨자에게 적는 등수 이름(「1등 커피머신」). */
export function tierLabel(tier: BoardTier): string { return tier.prize ? `${tier.name} ${tier.prize}`.slice(0, 80) : tier.name; }

/** 다음에 뽑을 등수와 그 등수에서 남은 사람 수. 다 뽑았거나 등수를 쓰지 않으면 tier가 null이다. */
export function nextTier(program: BoardProgram): { tier: BoardTier | null; left: number } {
  const remaining = Math.max(0, program.quota - program.winners);
  if (!remaining || !program.tiers.length) return { tier: null, left: remaining };
  const taken = new Map<string, number>();
  for (const pick of program.picks) if (!pick.cancelled) taken.set(pick.tier, (taken.get(pick.tier) ?? 0) + 1);
  for (const tier of program.tiers) {
    const label = tierLabel(tier);
    const have = taken.get(label) ?? 0;
    if (have < tier.count) return { tier, left: tier.count - have };
    // 이름이 같은 등수가 둘이면 앞의 것부터 채운다(server tierForWinner와 같은 규칙).
    taken.set(label, have - tier.count);
  }
  return { tier: program.tiers[program.tiers.length - 1], left: remaining };
}

function programOver(program: BoardProgram): boolean {
  return !program.reveal && (program.status === "CLOSED" || (program.quota > 0 && program.winners >= program.quota));
}

const POOL_SHORT: Record<Pool, string> = { in: "입장한 사람", lucky: "번호 받은 사람", enter: "응모한 사람" };
type Draft = Omit<BoardCard, "state"> & { base: CardState };

function programCard(program: BoardProgram): Draft {
  const over = programOver(program);
  const base: CardState = over ? "done" : program.reveal || program.winners > 0 || program.entryOpen ? "live" : "ready";
  const { tier } = nextTier(program);
  return {
    key: `draw:${program.id}`, kind: "draw", title: program.name || "이름 없는 추첨", tv: !over || Boolean(program.lastDrawId),
    // 추첨은 무대에서 뽑는다. 응모를 받을 때만 휴대폰에도 띄운다.
    phones: program.pool === "enter" && !over && (program.entryOpen || program.winners === 0),
    detail: over ? `끝남 · ${program.winners}명 뽑음` : `${program.limit}${program.company ? `입장한 업체 중 ${program.quota}곳` : `${POOL_SHORT[program.pool]} 중 ${program.quota}명`}`,
    now: program.entryOpen ? `${program.entries}명 응모` : tier && program.winners > 0 ? `${tier.name} 차례` : "", base,
  };
}

/** 여러 개 고르는 투표가 아직 열린 적이 없는지. 만들면 닫힌 채로 저장되고, 띄울 때 연다. */
function voteReady(vote: BoardVote): boolean {
  return vote.status === "DRAFT" || (vote.status === "CLOSED" && !vote.resultsPublished && vote.voters === 0);
}

const ORDER: Record<CardState, number> = { onAir: 0, live: 1, ready: 2, done: 3 };

/** 만든 이벤트 전부: 화면에 나오는 것 → 진행 중 → 아직 안 띄운 것 → 끝난 것. 같은 묶음 안에서는 종류 순서다. */
export function boardCards(source: BoardSource, screens: BoardScreen[] = []): BoardCard[] {
  const cards: Draft[] = source.drawPrograms.map(programCard);
  const of = (type: BoardModule["type"]) => source.modules.filter((item) => item.type === type);
  for (const module of of("draw")) {
    const base = moduleState(module);
    cards.push({
      key: `pick:${module.id}`, kind: "pick", title: module.title || "이름 없는 추첨", tv: true, phones: base !== "done", base,
      detail: base === "done" ? `끝남 · ${module.lastDraw?.names.length ?? 0}명 뽑음` : module.entry ? "응모한 사람 중에서" : "입장한 사람 중에서", now: module.entry && module.status === "OPEN" ? `${module.entries}명 응모` : "",
    });
  }
  for (const module of of("poll")) {
    const base = moduleState(module);
    cards.push({ key: `poll:${module.id}`, kind: "poll", title: module.title || "이름 없는 투표", tv: true, phones: base !== "done", base, detail: base === "done" ? `끝남 · ${module.received}명 투표` : `투표 · 보기 ${module.options.length}개`, now: base === "live" ? `${module.received}명 투표` : "" });
  }
  if (source.vote) {
    const vote = source.vote;
    const base: CardState = voteReady(vote) ? "ready" : vote.status === "CLOSED" && vote.resultsPublished ? "done" : "live";
    cards.push({ key: "teamVote", kind: "teamVote", title: vote.title || "팀 투표", tv: true, phones: base !== "done", base, detail: base === "done" ? `끝남 · ${vote.voters}명 투표` : `투표 · 보기 ${vote.teams.length}개 중 ${vote.pickCount}개 고르기`, now: base === "live" ? `${vote.voters}명 투표` : "" });
  }
  // 문제가 빠져 빈 묶음만 남았으면 묶음 대신 「퀴즈」 카드 하나가 남은 문제를 모두 진행한다(문제가 사라지지 않게).
  const has = (id: string) => source.quizzes.some((quiz) => quiz.id === id);
  const loose = source.quizzes.length > 0 && source.quizSets.every((set) => !set.moduleIds.some(has));
  const running = quizKeyOf(source.quizLive);
  const quizCard = (key: string, title: string, ids: string[]) => {
    const live = running === key ? source.quizLive : null;
    const over = !live && ids.length > 0 && ids.every((id) => source.quizzes.find((quiz) => quiz.id === id)?.revealed);
    cards.push({
      key, kind: "quiz", title, tv: true, phones: !over, base: live ? "live" : over ? "done" : "ready",
      detail: over ? `끝남 · ${ids.length}문제` : `퀴즈 · ${ids.length}문제`, now: live ? (live.phase === "INTRO" ? "곧 시작" : `${live.index + 1}번째 문제`) : "",
    });
  };
  for (const set of loose ? [] : source.quizSets) quizCard(`quizSet:${set.id}`, set.title || "이름 없는 퀴즈", set.moduleIds.filter(has));
  if (loose) quizCard("quizAll", "퀴즈", source.quizzes.map((quiz) => quiz.id));
  // 퀴즈가 하나면 그 퀴즈의 순위로 충분하다. 여럿일 때만 모두 더한 순위를 따로 띄울 수 있다.
  if (source.quizSets.length > 1 || (source.display.type === "quizrank" && !source.display.setId)) {
    cards.push({ key: "quizRank", kind: "rank", title: "퀴즈 전체 순위", tv: source.quizRankCount > 0, phones: false, base: "ready", detail: source.quizRankCount ? `모든 퀴즈를 더한 순위 · ${source.quizRankCount}명` : "아직 답한 사람이 없습니다", now: "" });
  }
  for (const module of of("qa")) {
    const base = moduleState(module);
    cards.push({
      key: `qa:${module.id}`, kind: "qa", title: module.title || "이름 없는 Q&A", phones: base !== "done", base,
      // 마감한 Q&A는 고른 질문이 있을 때만 다시 띄울 수 있다(서버 규칙).
      tv: base !== "done" || source.questions.some((question) => question.moduleId === module.id && question.approved),
      detail: base === "done" ? `끝남 · 질문 ${module.received}개` : module.received ? `Q&A · 질문 ${module.received}개` : "Q&A", now: base === "live" ? `질문 ${module.received}개` : "",
    });
  }
  for (const module of of("survey")) {
    const base = moduleState(module);
    cards.push({ key: `survey:${module.id}`, kind: "survey", title: module.title || "이름 없는 만족도 평가", tv: base !== "done", phones: base !== "done", base, detail: base === "done" ? `끝남 · ${module.received}명 응답` : `만족도 평가 · 질문 ${module.questions.length}개`, now: base === "live" ? `${module.received}명 응답` : "" });
  }
  for (const roulette of source.roulettes) {
    const base: CardState = roulette.status === "OPEN" ? "live" : roulette.status === "CLOSED" ? "done" : "ready";
    cards.push({ key: roulette.key, kind: "roulette", title: roulette.name || "룰렛", tv: true, phones: true, base, detail: base === "done" ? `끝남 · ${roulette.spins}번 돌림` : `룰렛 · 경품 ${roulette.prizes.filter((prize) => !prize.noReward).length}가지`, now: base === "live" ? `${roulette.spins}번 돌림` : "" });
  }
  // 럭키번호는 추첨에서 「누구 중에서」로 고른다. 휴대폰에 번호만 띄워 둔 예전 상태일 때만 내릴 수 있게 카드로 보인다.
  if (source.spotlight?.kind === "lucky") cards.push({ key: "lucky", kind: "lucky", title: "럭키번호", tv: false, phones: true, base: "ready", detail: `번호 받은 사람 ${source.lucky.given}명`, now: "" });
  for (const scene of source.scenes) cards.push({ key: `scene:${scene.id}`, kind: "scene", title: scene.title || "제목 없는 화면", tv: true, phones: false, base: "ready", detail: "직접 꾸민 화면", now: "" });
  return cards
    .map(({ base, ...card }): BoardCard => ({ ...card, state: mainShows(card, source) || screensShowing(card, screens, source).length > 0 || phonesShow(card, source) ? "onAir" : base }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state]);
}

/** 진행이 끝난 이벤트인지. 결과가 화면에 나오는 중이어도 끝난 것은 끝난 것이다. */
export function isOver(card: CardRef, source: BoardSource): boolean {
  if (card.kind === "draw") { const program = programOf(card, source); return Boolean(program && programOver(program)); }
  if (card.kind === "quiz") {
    if (quizKeyOf(source.quizLive) === card.key) return false;
    const ids = quizIdsOf(card, source);
    return ids.length > 0 && ids.every((id) => source.quizzes.find((quiz) => quiz.id === id)?.revealed);
  }
  if (card.kind === "teamVote") return Boolean(source.vote && source.vote.status === "CLOSED" && source.vote.resultsPublished);
  if (card.kind === "roulette") return wheelOf(card, source)?.status === "CLOSED";
  const module = source.modules.find((item) => item.id === idOf(card.key));
  return Boolean(module && moduleState(module) === "done");
}

/** 이 퀴즈 카드가 진행하는 문제(순서대로). */
export function quizIdsOf(card: CardRef, source: BoardSource): string[] {
  const all = source.quizzes.map((quiz) => quiz.id);
  if (card.key === "quizAll") return all;
  return (source.quizSets.find((set) => `quizSet:${set.id}` === card.key)?.moduleIds ?? []).filter((id) => all.includes(id));
}

/** 이 이벤트만 따로 꾸밀 때의 이름표(server/live-style.js)와 미리보기에 그릴 장면(live/look-model.ts PreviewScene). */
export type LookTarget = {
  id: string;
  scene: { type: "draw" | "quiz" | "poll" | "vote" | "qa" | "survey" | "roulette"; id?: string; title?: string; options?: string[]; typed?: boolean; ranking?: boolean; quiz?: { setId: string; title: string; total: number } };
};
/** 「화면 꾸미기」를 열 수 있는 이벤트인지. 직접 꾸민 화면은 「고치기」가 곧 꾸미기이고, 순위와 럭키번호는 따로 꾸밀 것이 없다. */
export function lookOf(card: Pick<BoardCard, "key" | "kind" | "title">, source: BoardSource): LookTarget | null {
  const { key, kind, title } = card;
  if (kind === "roulette") { const wheel = wheelOf(card, source); return wheel ? { id: key, scene: { type: kind, id: wheel.id, title: wheel.name } } : null; }
  if (kind === "teamVote") return source.vote?.teams.length ? { id: kind, scene: { type: "vote", title, options: source.vote.teams.map((team) => team.name) } } : null;
  if (kind === "draw" || kind === "pick") {
    const id = kind === "pick" ? idOf(key) : programOf(card, source)?.moduleId;
    return id ? { id, scene: { type: "draw", id, title } } : null;
  }
  if (kind === "quiz") {
    const ids = quizIdsOf(card, source);
    const first = source.quizzes.find((quiz) => quiz.id === ids[0]);
    return { id: key, scene: { type: kind, ...(first ? { id: first.id, title: first.title, options: first.options, typed: first.kind === "text" } : {}), quiz: { setId: key === "quizAll" ? "" : idOf(key), title: key === "quizAll" ? "" : title, total: Math.max(1, ids.length) } } };
  }
  if (kind !== "poll" && kind !== "qa" && kind !== "survey") return null;
  const module = source.modules.find((item) => item.id === idOf(key));
  return module ? { id: module.id, scene: { type: kind, id: module.id, title: module.title, options: module.options, ranking: module.ranking } } : null;
}

/** 참가가 확정된 사람 수. */
export function confirmedPeople(workspace: Record<string, unknown>): number {
  return rows(workspace.participants).filter((person) => text(person.status).toUpperCase() === "APPROVED" && person.cancelled !== true && person.erased !== true).length;
}

// ---- 화면 고르기(복수) ---------------------------------------------------------------------------

/** 참가자 휴대폰 · 행사 대형 화면(예전에 주소로 연 화면) · TV 한 대. */
export type Target = { kind: "phones" } | { kind: "main" } | { kind: "screen"; id: string };

export function targetKey(target: Target): string { return target.kind === "screen" ? `screen:${target.id}` : target.kind; }

/**
 * 처음 골라 둘 화면: 휴대폰(되는 이벤트면)과, 고를 수 있는 큰 화면이 하나뿐이면 그것.
 * 둘 이상이면 미리 고르지 않는다. 지난번에 고른 TV를 미리 골라 두었더니 새로 연결한 TV와 함께 바뀌어, TV마다 따로 띄울 수 없었다(owner 2026-12-30).
 * 끊긴 TV(lost)도 미리 고르지 않는다: 아무것도 안 나오는 화면에 띄웠다고 믿게 된다.
 */
export function defaultTargets(open: Target[], lost: string[] = []): Target[] {
  const big = open.filter((item) => item.kind !== "phones");
  const only = big.length === 1 && !(big[0].kind === "screen" && lost.includes(big[0].id)) ? big : [];
  return [...open.filter((item) => item.kind === "phones"), ...only];
}

/** 고른 화면들을 명령의 단위로: 행사 대형 화면 · TV id들 · 참가자 휴대폰. */
export function spread(targets: Target[]): { main: boolean; screenIds: string[]; phones: boolean } {
  return {
    main: targets.some((item) => item.kind === "main"),
    screenIds: [...new Set(targets.flatMap((item) => (item.kind === "screen" ? [item.id] : [])))],
    phones: targets.some((item) => item.kind === "phones"),
  };
}

/** 지금 이 카드가 나오는 화면들(진행 중에 결과나 다음 장면을 띄울 곳). */
export function shownTargets(card: CardRef, source: BoardSource, screens: BoardScreen[]): Target[] {
  return [
    ...(phonesShow(card, source) ? [{ kind: "phones" as const }] : []),
    ...(mainShows(card, source) ? [{ kind: "main" as const }] : []),
    ...pinnedOn(card, screens, source).map((id) => ({ kind: "screen" as const, id })),
  ];
}

// ---- 띄우기: 보낼 명령 차례 ----------------------------------------------------------------------

export type Step =
  | { command: string; payload: Record<string, unknown> }
  /** 고른 화면들에 보일 display(행사 대형 화면은 display.set, TV는 screen.content.set의 program 내용이 같은 모양). */
  | { show: Record<string, unknown> };

/** 진행(quizLive) 밖에서 따로 열려 있는 퀴즈 문제. 퀴즈를 시작하려면 먼저 마감해야 한다. */
export function openQuizIds(source: BoardSource): string[] {
  return source.quizLive?.active ? [] : source.quizzes.filter((quiz) => quiz.status === "OPEN").map((quiz) => quiz.id);
}

function screenStep(content: Record<string, unknown>, ids: string[], screens: BoardScreen[]): Step[] {
  if (!ids.length) return [];
  return [{ command: "screen.content.set", payload: { targets: ids, expected: Object.fromEntries(ids.map((id) => [id, screens.find((screen) => screen.id === id)?.revision ?? 0])), content } }];
}

/** 추첨이 지금 화면에 보일 장면: 공개 중인 결과 → 다음 뽑기를 기다리는 장면 → 다 뽑았으면 마지막 결과. */
function drawScene(program: BoardProgram): Record<string, unknown> | null {
  if (!program.moduleId) return null;
  if (program.reveal) return { type: "draw", moduleId: program.moduleId, drawId: program.reveal.outcomeId };
  if (!programOver(program)) return { type: "draw", moduleId: program.moduleId, ready: true, programId: program.id };
  return program.lastDrawId ? { type: "draw", moduleId: program.moduleId, drawId: program.lastDrawId } : null;
}

/** 「n곳에 띄우기」 한 번에 보낼 명령. 아직 열지 않은 것은 먼저 열고, 이미 진행 중이면 고른 화면에 더 띄우기만 한다. */
export function launchSteps(card: CardRef, source: BoardSource, targets: Target[], screens: BoardScreen[] = []): Step[] {
  const id = idOf(card.key);
  const where = spread(targets);
  const big = where.main || where.screenIds.length > 0;
  const module = source.modules.find((item) => item.id === id);
  const open = (moduleId: string): Step => ({ command: "module.status", payload: { id: moduleId, status: "OPEN" } });
  const unopened = (item: BoardModule) => item.status === "DRAFT" || !item.published;
  const show = (display: Record<string, unknown> | null): Step[] => (big && display ? [{ show: display }] : []);
  const spot = spotlightOf(card, source);
  const push: Step[] = where.phones && spot ? [{ command: "attendee.spotlight.set", payload: spot }] : [];
  // Q&A는 고른 질문이 아직 없어도 띄운다: TV는 참여 QR과 함께 질문을 받는 안내가 되고, 고르면 그 자리에 질문이 나온다.
  if ((card.kind === "poll" || card.kind === "qa" || card.kind === "survey") && module) return [...(unopened(module) ? [open(id)] : []), ...show({ type: card.kind, moduleId: id }), ...push];
  if (card.kind === "pick" && module) {
    // 결과를 공개하기 전에는 응모(추첨) 안내 장면이, 공개한 뒤에는 결과가 나온다.
    return [...(unopened(module) ? [open(id)] : []), ...show({ type: "draw", moduleId: id, ...(module.lastDraw?.published ? { drawId: module.lastDraw.id } : {}) }), ...push];
  }
  if (card.kind === "quiz") {
    const live = source.quizLive;
    if (live && quizKeyOf(live) === card.key) {
      // 어느 문제인지는 서버가 안다: 시작하기 전이면 「곧 시작합니다」가, 아니면 지금 문제가 나온다.
      return [...(where.main ? [{ command: "display.set", payload: { type: "quiz" } }] : []), ...screenStep({ kind: "quiz" }, where.screenIds, screens), ...push];
    }
    const setId = card.key.startsWith("quizSet:") ? id : null;
    if (isOver(card, source)) return show({ type: "quizrank", ...(setId ? { setId } : {}) });
    // 따로 열어 둔 문제가 있으면 서버가 시작을 거절한다. 그 문제를 마감하고 시작한다.
    const closing: Step[] = openQuizIds(source).map((quizId) => ({ command: "module.status", payload: { id: quizId, status: "CLOSED" } }));
    return [...closing, { command: "quiz.live.start", payload: { expectedRevision: live?.revision ?? 0, ...(setId ? { setId } : {}), screens: { main: where.main, screenIds: where.screenIds } } }, ...push];
  }
  if (card.kind === "rank") return show({ type: "quizrank" });
  if (card.kind === "scene") return show({ type: "scene", sceneId: id });
  if (card.kind === "draw") {
    const program = programOf(card, source);
    if (!program) return [];
    return [
      ...(program.moduleId && source.closedModules.includes(program.moduleId) ? [open(program.moduleId)] : []),
      ...(program.status === "DRAFT" ? [{ command: "draw.program.save", payload: { id, status: "OPEN", published: true } }] : []),
      ...show(drawScene(program)), ...push,
    ];
  }
  if (card.kind === "roulette") {
    const wheel = wheelOf(card, source);
    if (!wheel) return [];
    return [...(wheel.status === "OPEN" ? [] : [{ command: "roulette.config.save-reviewed", payload: { ...wheel.target, status: "OPEN" } }]), ...show({ type: "roulette", ...(wheel.id ? { rouletteId: wheel.id } : {}) }), ...push];
  }
  if (card.kind === "teamVote" && source.vote) {
    const opening: Step[] = voteReady(source.vote) ? [{ command: "vote.config.save", payload: { status: "OPEN" } }] : [];
    return [...opening, ...show({ type: "vote" }), ...push];
  }
  if (card.kind === "lucky") return push;
  return [];
}

/**
 * 「내리기」가 보낼 것: 이 카드를 보이는 모든 화면에서 내린다. TV는 늘 나오던 화면으로 돌아가고(base), 행사 대형 화면은 기본 화면이 된다.
 * 참가자 휴대폰은 이 카드를 가리킬 때만 내린다(조건부라 다른 운영자가 새로 띄운 것은 그대로). 진행 중인 퀴즈는 끝낸다.
 * only = 고른 곳에서만 내린다. 나머지 화면에는 그대로 나오고, 퀴즈도 이어진다.
 */
export function lowerSteps(card: CardRef, source: BoardSource, screens: BoardScreen[], only: Target[] | null = null): Step[] {
  const live = card.kind === "quiz" && source.quizLive && quizKeyOf(source.quizLive) === card.key ? source.quizLive : null;
  const spot = spotlightOf(card, source);
  const phones: Step[] = spot && phonesShow(card, source)
    ? [{ command: "attendee.spotlight.set", payload: { kind: "none", ifKind: spot.kind, ...(typeof spot.moduleId === "string" ? { ifModuleId: spot.moduleId } : {}), ...(card.kind === "roulette" ? { ifRouletteId: text(spot.rouletteId) } : {}) } }] : [];
  const main: Step[] = [{ command: "display.set", payload: { type: "idle" } }];
  if (only) {
    const from = spread(only);
    return [
      ...(from.main && mainShows(card, source) ? main : []),
      ...screenStep({ kind: "base" }, pinnedOn(card, screens, source).filter((id) => from.screenIds.includes(id)), screens),
      ...(from.phones ? phones : []),
    ];
  }
  // 퀴즈를 끝내면 문제를 보이던 화면은 서버가 돌려놓는다. 순위를 띄워 둔 화면만 여기서 내린다.
  const pinned = live ? screens.filter((screen) => displayShows(card, screen.display, source)).map((screen) => screen.id) : pinnedOn(card, screens, source);
  return [
    ...(live ? [{ command: "quiz.live.end", payload: { expectedRevision: live.revision } }] : []),
    ...((live ? displayShows(card, source.display, source) : mainShows(card, source)) ? main : []),
    ...screenStep({ kind: "base" }, pinned, screens),
    ...(live ? [] : phones),
  ];
}

// ---- 지우기 ------------------------------------------------------------------------------------

/** ⋯ 「지우기」가 보낼 명령과 함께 사라지는 것. 지울 수 없는 카드(여러 개 고르는 투표·순위)는 null. */
export function removeSpec(card: CardRef, source: BoardSource): { steps: Step[]; loses: string } | null {
  const id = idOf(card.key);
  const program = programOf(card, source);
  if (program) {
    const gone = [program.pool === "enter" && program.entries ? `응모 ${program.entries}건` : "", program.winners ? `당첨 기록 ${program.winners}건` : ""].filter(Boolean).join("과 ");
    return { steps: [{ command: "draw.program.delete", payload: { id } }], loses: gone ? `${gone}도 지워집니다.${program.winners ? " 이미 만든 경품 지급 기록은 남습니다." : ""}` : "" };
  }
  const module = source.modules.find((item) => item.id === id);
  if (module && (card.kind === "poll" || card.kind === "qa" || card.kind === "survey" || card.kind === "pick")) {
    const count = card.kind === "pick" ? Math.max(module.entries, module.lastDraw ? 1 : 0) : module.received;
    const what = card.kind === "qa" ? `받은 질문 ${count}개도` : card.kind === "pick" ? "응모와 당첨 기록도" : `받은 답 ${count}개도`;
    return { steps: [{ command: "module.remove", payload: { id } }], loses: count ? `${what} 지워집니다.` : "" };
  }
  if (card.kind === "quiz") {
    const ids = quizIdsOf(card, source);
    const set = source.quizSets.find((item) => `quizSet:${item.id}` === card.key);
    if (!set && card.key !== "quizAll") return null;
    // 다른 퀴즈도 쓰는 문제는 남기고, 이 퀴즈만 쓰던 문제는 함께 지운다(화면 어디에도 안 보이는 문제가 남지 않게).
    const mine = ids.filter((quizId) => !source.quizSets.some((item) => item.id !== set?.id && item.moduleIds.includes(quizId)));
    const answers = mine.reduce((sum, quizId) => sum + (source.quizzes.find((quiz) => quiz.id === quizId)?.answered ?? 0), 0);
    const end: Step[] = source.quizLive && quizKeyOf(source.quizLive) === card.key ? [{ command: "quiz.live.end", payload: { expectedRevision: source.quizLive.revision } }] : [];
    return {
      steps: [...end, ...mine.map((quizId): Step => ({ command: "module.remove", payload: { id: quizId } })), ...(set ? [set] : source.quizSets).map((item): Step => ({ command: "quiz.set.delete", payload: { id: item.id } }))],
      loses: answers ? `받은 답 ${answers}개도 지워집니다.` : "",
    };
  }
  const wheel = wheelOf(card, source);
  if (wheel) {
    return {
      steps: [{ command: "roulette.delete", payload: wheel.target }],
      loses: wheel.spins ? `돌린 기록 ${wheel.spins}건도 지워집니다. 이미 만든 경품 지급 기록은 남습니다.` : "",
    };
  }
  if (card.kind === "scene") {
    const scene = source.scenes.find((item) => item.id === id);
    return scene ? { steps: [{ command: "scene.delete", payload: { id, expectedRevision: scene.revision } }], loses: "" } : null;
  }
  return null;
}

/** 서버가 알려 준 말을 운영자 말로. */
/** 서버가 「… 변경했습니다. 최신 내용을 불러온 뒤 …」라고만 답하는 것도 있다. 창이 스스로 다시 읽으므로 한 번 더 누르면 된다. */
const OLD_VERSION = /^(?!그사이).*(?:변경했|변경되었|변경됐|바뀌었)습니다\..*최신/u;
export function friendlyError(status: number, code: string, message: string): string {
  if (status === 409 && (/CHANGED$/.test(code) || OLD_VERSION.test(message))) return "그사이 다른 곳에서 바뀌었습니다. 한 번 더 눌러 주세요.";
  if (code === "DRAW_REVEAL_PENDING") return "앞 사람의 이름을 아직 다 보이지 않았습니다. 모두 보인 뒤에 뽑아 주세요.";
  if (code === "DRAW_ENTRY_OPEN") return "아직 응모를 받고 있습니다. 응모를 마감한 뒤에 뽑아 주세요.";
  if (code === "DRAW_NOT_ON_BOARD") return "이 추첨이 화면에 나오고 있지 않습니다. 화면에 먼저 띄워 주세요.";
  if (code === "DRAW_SPIN_ENDED") return "다른 곳에서 먼저 멈췄거나 시간이 지나 끝났습니다. 화면에 나온 결과를 먼저 확인하세요.";
  if (code === "QUIZ_LIVE_ACTIVE") return "다른 퀴즈를 진행하고 있습니다. 그 퀴즈를 내린 뒤에 띄워 주세요.";
  if (code === "QUIZ_LIVE_OPEN_EXISTS") return "따로 열려 있는 문제가 있습니다. 한 번 더 누르면 그 문제를 마감하고 시작합니다.";
  if (code === "QUIZ_LIVE_EMPTY") return "이 퀴즈는 모든 문제의 정답을 이미 공개했습니다.";
  if (code === "SPOTLIGHT_NOT_PUBLIC") return "휴대폰에 띄우지 못했습니다. 한 번 더 눌러 주세요.";
  if (code === "DRAW_POOL_EMPTY" || (status === 409 && /참가자가 부족|대상 업체가 부족/.test(message))) return "뽑을 수 있는 사람이 모자랍니다. 입장한 사람과 이미 당첨된 사람을 확인해 주세요.";
  return message || "처리하지 못했습니다.";
}
