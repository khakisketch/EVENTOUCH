'use strict';

const crypto = require('node:crypto');
const { presentDrawCandidates, entryDrawCandidates, legacyWinnerIds } = require('../draw-eligibility');
const { baseContentOf, putScreenContent, returnToBase } = require('../screen-content');
const { parseQuizAnswers, gradeQuizAnswer, quizAnswers, manualOrAuto, contrastRatio, normalizeQuizAnswer } = require('../quiz-answer');
const sceneRules = require('../screen-scenes');
const sceneElementRules = require('../../apps/web/lib/scene-elements.cjs');
const liveRun = require('../live-run');
const { pruneLiveStyle } = require('../live-style');
const { quizRanking } = require('../quiz-score');
const { NOTICES_ON_SCREEN_MAX, noticeIdsOf, noticeTarget } = require('../notice-display');
const { wheelIdOf, wheelOf } = require('../roulette-wheels');
const { eulParticle, eunParticle } = require('../../apps/web/lib/korean-particle.cjs');

const COMMANDS = new Set([
  'module.save',
  'quiz.bulk.save',
  'quiz.edit.save',
  'module.status',
  'module.reveal',
  'module.delete',
  'module.remove',
  'module.reorder',
  'quiz.config.save',
  'quiz.set.save',
  'quiz.set.delete',
  'quiz.live.start',
  'quiz.live.next',
  'quiz.live.end',
  'response.submit',
  'response.grade',
  'question.submit',
  'question.edit',
  'question.edit.approve',
  'question.edit.reject',
  'question.manage',
  'question.like',
  'photo.submit',
  'photo.moderate',
  'post.submit',
  'post.moderate',
  'draw.enter',
  'draw.run',
  'draw.publish',
  'display.set',
  'attendee.spotlight.set',
  'scene.save',
  'scene.delete',
  'scene.reorder',
]);

const MODULE_TYPES = new Set(['poll', 'quiz', 'qa', 'draw', 'survey', 'photo', 'board']);
const RESPONSE_TYPES = new Set(['poll', 'quiz', 'survey']);
const ATTENDEE_CONTENT_STAGES = new Set(['READY', 'LIVE', 'ENDED']);

function list(value) {
  return Array.isArray(value) ? value : [];
}

function requireText(ctx, value, label, max, field) {
  const text = ctx.clean(value, max);
  if (!text) throw ctx.fail(400, `${label}${eulParticle(label)} 입력하세요`, field);
  return text;
}

function featureEnabled(ctx, feature) {
  if (!list(ctx.event.features).includes(feature)) throw ctx.fail(409, '이 행사에서는 쓰지 않는 기능입니다');
}

function ensureAttendeeCanSubmit(ctx) {
  const stage = String(ctx.event.stage || '').toUpperCase();
  if (!ATTENDEE_CONTENT_STAGES.has(stage)) throw ctx.fail(409, '현재 참여 콘텐츠를 이용할 수 없습니다');
  const person = ctx.participant;
  if (!person || String(person.status).toUpperCase() !== 'APPROVED') {
    throw ctx.fail(403, '참가 확정 후 참여할 수 있습니다');
  }
}

function findModule(ctx, id) {
  const module = list(ctx.workspace.modules).find((item) => item && item.id === ctx.clean(id, 120));
  if (!module) throw ctx.fail(404, '참여 콘텐츠를 찾을 수 없습니다');
  return module;
}

function requireModule(ctx, id, type, { status = 'OPEN' } = {}) {
  const module = findModule(ctx, id);
  if (module.type !== type) throw ctx.fail(400, '참여 콘텐츠 종류를 확인하세요');
  featureEnabled(ctx, type);
  if (module.published !== true || (status && module.status !== status)) {
    throw ctx.fail(409, '현재 참여할 수 있는 프로그램이 아닙니다');
  }
  return module;
}

function contentVersion(module) {
  return Number.isSafeInteger(module && module.contentVersion) && module.contentVersion >= 0 ? module.contentVersion : 0;
}

function guardContentVersion(ctx, module, input) {
  if (input.expectedContentVersion === undefined) return;
  if (!Number.isSafeInteger(input.expectedContentVersion) || input.expectedContentVersion < 0) {
    throw ctx.fail(400, '확인한 참여 콘텐츠를 다시 불러오세요', 'expectedContentVersion');
  }
  if (input.expectedContentVersion !== contentVersion(module)) {
    throw ctx.fail(409, '참여 내용이 변경되었습니다. 최신 내용을 확인한 뒤 다시 제출하세요', 'expectedContentVersion', 'MODULE_CONTENT_CHANGED');
  }
}

function normalizeDisplaySnapshot(value) {
  // The console freezes the output it reviewed (type/moduleId/noticeId/drawId
  // as strings, '' when absent, hidden as a boolean) and sends it back as
  // expectedDisplay. Null and '' compare equal so legacy rows without the
  // newer keys still match a snapshot taken from them.
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const text = (field) => (typeof source[field] === 'string' ? source[field] : '');
  return {
    type: typeof source.type === 'string' ? source.type : '',
    moduleId: text('moduleId'),
    noticeId: text('noticeId'),
    drawId: text('drawId'),
    sceneId: text('sceneId'),
    at: text('at'),
    hidden: source.hidden === true,
  };
}

function sameDisplaySnapshot(a, b) {
  return a.type === b.type && a.moduleId === b.moduleId && a.noticeId === b.noticeId &&
    a.drawId === b.drawId && a.sceneId === b.sceneId && a.at === b.at && a.hidden === b.hidden;
}

// Compare-and-set for the venue screen, under the caller's locked
// transaction: a concurrent change (or a forged body) answers 409 before
// anything is mutated, so a stale start never applies half a change.
// Absent guard (legacy clients) keeps legacy behavior.
function guardExpectedDisplay(ctx, input) {
  if (input.expectedDisplay === undefined || input.expectedDisplay === null) return;
  if (!input.expectedDisplay || typeof input.expectedDisplay !== 'object' || Array.isArray(input.expectedDisplay)) {
    throw ctx.fail(400, '확인한 대형 화면 정보를 다시 불러오세요', 'expectedDisplay');
  }
  const expected = normalizeDisplaySnapshot(input.expectedDisplay);
  const current = normalizeDisplaySnapshot(ctx.workspace.display);
  if (!sameDisplaySnapshot(expected, current)) {
    throw ctx.fail(409, '대형 화면이 그사이 바뀌었습니다. 최신 상태를 확인한 뒤 다시 시도하세요', 'expectedDisplay', 'DISPLAY_CHANGED');
  }
}

function rejectForgedDisplayCombo(ctx, input) {
  // expectedDisplay only rides along with an explicit showOnScreen start;
  // alone it is a forged combo, not a guard.
  if (input.showOnScreen !== true && input.expectedDisplay !== undefined && input.expectedDisplay !== null) {
    throw ctx.fail(400, '확인한 대형 화면 정보는 화면에 띄울 때만 함께 보낼 수 있습니다', 'expectedDisplay');
  }
}

function sameDefinition(old, next) {
  const values = (source) => {
    const type = String(source.type || '');
    return [type, String(source.title || ''),
      type === 'poll' ? list(source.options) : null,
      type === 'poll' ? source.resultsAfterClose === true : null,
      type === 'poll' ? source.pollStyle === 'ranking' : null,
      type === 'quiz' ? quizAnswers(source) : null,
      type === 'quiz' ? source.quizKind === 'choice' : null,
      type === 'quiz' && source.quizKind === 'choice' ? list(source.options) : null,
      type === 'survey' ? list(source.questions) : null];
  };
  return JSON.stringify(values(old)) === JSON.stringify(values(next));
}

function saveModule(ctx, input) {
  const type = ctx.clean(input.type, 24).toLowerCase();
  if (!MODULE_TYPES.has(type)) throw ctx.fail(400, '프로그램 형식을 선택하세요', 'type');
  featureEnabled(ctx, type);
  const id = ctx.clean(input.id || ctx.makeId('module'), 120);
  const old = list(ctx.workspace.modules).find((item) => item && item.id === id);
  // 설정 팝업은 열 때 본 버전을 함께 보낸다: 그사이 지워졌거나 다른 운영자가 고쳤으면 덮어쓰지 않는다.
  if (!old && input.expectedContentVersion !== undefined) throw ctx.fail(409, '이미 삭제된 이벤트입니다', 'id', 'MODULE_CONTENT_CHANGED');
  if (old) guardContentVersion(ctx, old, input);
  if (old && list(ctx.workspace.responses).some((response) => response.moduleId === id)) {
    throw ctx.fail(409, '접수된 응답이 있어 프로그램 설정을 바꿀 수 없습니다. 다른 설정이 필요하면 새 프로그램을 만드세요');
  }
  if (old && old.type === 'qa' && list(ctx.workspace.questions).some((question) => question && question.moduleId === id)) {
    throw ctx.fail(409, '접수된 질문이 있어 프로그램 설정을 바꿀 수 없습니다. 질문과 답변은 아래에서 관리하세요');
  }
  const title = requireText(ctx, input.title, '제목', 100, 'title');
  const options = (Array.isArray(input.options) ? input.options : String(input.options || '').split(/\r?\n/))
    .map((value) => ctx.clean(value, 200))
    .filter(Boolean);
  if (new Set(options).size !== options.length) throw ctx.fail(400, '선택지에 중복된 항목이 있습니다', 'options');
  if (type === 'poll' && options.length < 2) throw ctx.fail(400, '투표 선택지는 두 개 이상 입력하세요', 'options');
  let answer = ctx.clean(input.answer, 500);
  let answers;
  const quizKind = type === 'quiz' && input.quizKind === 'choice' ? 'choice' : 'text';
  if (type === 'quiz' && input.quizKind !== undefined && !['choice', 'text'].includes(input.quizKind)) {
    throw ctx.fail(400, '퀴즈 방식을 선택하세요', 'quizKind');
  }
  if (type === 'poll' && input.pollStyle !== undefined && !['bar', 'ranking'].includes(input.pollStyle)) {
    throw ctx.fail(400, '투표 방식을 선택하세요', 'pollStyle');
  }
  if (input.entryMode !== undefined && input.entryMode !== null && !['ENTRY', 'PRESENT'].includes(input.entryMode)) {
    throw ctx.fail(400, '추첨 방식을 선택하세요', 'entryMode');
  }
  const entryMode = type === 'draw' && input.entryMode === 'ENTRY' ? 'ENTRY' : null;
  if (type !== 'draw' && input.entryMode === 'ENTRY') throw ctx.fail(400, '응모 방식은 추첨에서만 쓸 수 있습니다', 'entryMode');
  if (old && old.type === 'draw' && (old.entryMode === 'ENTRY') !== (entryMode === 'ENTRY') &&
      list(ctx.workspace.drawEntries).some((entry) => entry && entry.moduleId === id)) {
    throw ctx.fail(409, '접수된 응모가 있어 추첨 방식을 바꿀 수 없습니다. 다른 방식이 필요하면 새 추첨을 만드세요');
  }
  if (type === 'quiz' && quizKind === 'choice') {
    // 객관식: 보기 2~6개, 정답은 보기 중 하나. 정답 글자가 곧 채점 기준이라 기존 채점·공개가 그대로 동작한다.
    if (options.length < 2 || options.length > 6) throw ctx.fail(400, '보기는 2개 이상 6개 이하로 입력하세요', 'options');
    if (new Set(options.map(normalizeQuizAnswer)).size !== options.length) throw ctx.fail(400, '보기에 같은 항목이 있습니다', 'options');
    if (!options.includes(answer)) throw ctx.fail(400, '정답을 보기 중에서 고르세요', 'answer');
    answers = [answer];
  } else if (type === 'quiz') {
    const parsed = parseQuizAnswers(input, old ? quizAnswers(old) : []);
    if (parsed.error) throw ctx.fail(400, parsed.error, 'answers');
    answers = parsed.answers;
    answer = answers[0];
  }
  const questionsValue = Array.isArray(input.questions)
    ? input.questions
    : String(input.questions || '전반적인 만족도\n프로그램 구성\n현장 운영\n행사장 편의성\n재참석 의향').split(/\r?\n/);
  const questions = questionsValue.map((value) => ctx.clean(value, 200)).filter(Boolean);
  if (type === 'survey' && (!questions.length || new Set(questions).size !== questions.length)) {
    throw ctx.fail(400, '설문 항목을 확인하세요', 'questions');
  }
  const module = {
    id,
    type,
    title,
    status: old ? old.status : 'DRAFT',
    options,
    answer,
    ...(answers ? { answers } : {}),
    ...(type === 'quiz' && quizKind === 'choice' ? { quizKind } : {}),
    ...(type === 'quiz' ? { order: Number.isSafeInteger(old && old.order) ? old.order : nextQuizOrder(ctx) } : {}),
    questions,
    published: old ? old.published === true : false,
    revealed: old ? old.revealed === true : false,
    // Poll only, per program: hide the tally from phones and the venue board
    // until the poll closes. Off by default (live results, the common format).
    ...(type === 'poll' && input.resultsAfterClose === true ? { resultsAfterClose: true } : {}),
    // 순위 투표: 한 사람 한 표 그대로, 대형 화면이 득표순 순위로 보여 준다. 없으면 일반 투표.
    ...(type === 'poll' && input.pollStyle === 'ranking' ? { pollStyle: 'ranking' } : {}),
    // 간단 추첨: 응모 방식은 참가자가 응모한 사람 중에서 뽑는다. 없으면 지금 입장 중인 참가자 중에서 뽑는 기존 방식.
    ...(entryMode ? { entryMode } : {}),
  };
  const previousVersion = contentVersion(old);
  const changed = !old || !sameDefinition(old, module);
  if (changed && previousVersion >= Number.MAX_SAFE_INTEGER) throw ctx.fail(409, '콘텐츠 버전을 갱신할 수 없습니다. 운영자에게 문의하세요');
  module.contentVersion = previousVersion + (changed ? 1 : 0);
  if (old) {
    Object.assign(old, module);
    if (module.resultsAfterClose !== true) delete old.resultsAfterClose;
    if (!answers) delete old.answers;
    if (module.quizKind !== 'choice') delete old.quizKind;
    if (module.pollStyle !== 'ranking') delete old.pollStyle;
    if (module.entryMode !== 'ENTRY') delete old.entryMode;
  } else {
    ctx.workspace.modules.push(module);
    // A quiz added during a live run is never auto-opened; it joins the end of the queue so total/index show it now.
    const live = type === 'quiz' ? quizLive(ctx) : null;
    if (live && live.active === true && !live.setId) refreshQuizQueue(ctx, live);
  }
  return { status: old ? 200 : 201, body: { module } };
}

// 퀴즈 여러 문제를 한 번에 만든다(owner 2026-12-22): 문제마다 module.save 규칙을 그대로 쓰고, 하나라도 막히면 아무것도 만들지 않는다.
// 요청 전체가 한 영수증·한 감사 줄·한 트랜잭션이다. 이름이 있으면 만든 순서대로 퀴즈 묶음 하나로 묶는다.
const QUIZ_BULK_MAX = 30;

function saveQuizBulk(ctx, input) {
  featureEnabled(ctx, 'quiz');
  const rows = Array.isArray(input.questions) ? input.questions : [];
  if (!rows.length) throw ctx.fail(400, '만들 문제를 1개 이상 넣어 주세요', 'questions');
  if (rows.length > QUIZ_BULK_MAX) throw ctx.fail(400, `한 번에 ${QUIZ_BULK_MAX}문제까지 만들 수 있습니다`, 'questions');
  const wantsSet = input.setTitle !== undefined && input.setTitle !== null && String(input.setTitle).trim() !== '';
  const modules = list(ctx.workspace.modules);
  const beforeModules = modules.length;
  const beforeSets = ctx.workspace.quizSets;
  const created = [];
  try {
    rows.forEach((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw ctx.fail(400, '문제 내용을 확인하세요', `questions.${index}`);
      const { id: ignored, type: ignoredType, ...fields } = row;
      try {
        created.push(saveModule(ctx, { ...fields, type: 'quiz' }).body.module);
      } catch (error) {
        if (error && error.status) {
          error.message = `${index + 1}번 문제: ${error.message}`;
          error.field = error.field ? `questions.${index}.${error.field}` : `questions.${index}`;
        }
        throw error;
      }
    });
    const quizSet = wantsSet ? saveQuizSet(ctx, { title: input.setTitle, moduleIds: created.map((item) => item.id) }).body.quizSet : null;
    return { status: 201, body: { modules: created, ...(quizSet ? { quizSet } : {}) } };
  } catch (error) {
    ctx.workspace.modules.length = beforeModules;
    ctx.workspace.quizSets = beforeSets;
    throw error;
  }
}

// 퀴즈 하나를 통째로 고친다(라이브 이벤트 현황의 「퀴즈 설정」 팝업, owner 2026-12-22): 이름·문제 내용·추가·삭제·순서가 한 명령이라
// 중간에 끊겨 반만 저장되는 일이 없다. id가 없으면 묶음에 넣지 않은 문제까지 포함한 「전체 문제」를 고친다.
// expected에는 팝업을 열 때 본 이름과 문제별 버전을 보낸다. 다르면 다른 운영자의 수정을 덮어쓰지 않고 409로 멈춘다.
function saveQuizEdit(ctx, input) {
  featureEnabled(ctx, 'quiz');
  const set = input.id === undefined || input.id === null || input.id === '' ? null : findQuizSet(ctx, input.id);
  const live = quizLive(ctx);
  if (set) rejectRunningSet(ctx, set);
  else if (live && live.active === true) throw ctx.fail(409, '퀴즈 진행 중에는 문제를 바꿀 수 없습니다', undefined, 'QUIZ_LIVE_ACTIVE');
  const all = quizModules(ctx);
  const current = set ? list(set.moduleIds).map((id) => all.find((item) => item.id === id)).filter(Boolean) : all;
  const expected = input.expected && typeof input.expected === 'object' && Array.isArray(input.expected.modules) ? input.expected : null;
  if (!expected) throw ctx.fail(400, '확인한 퀴즈를 다시 불러오세요', 'expected');
  const stamp = (rows) => rows.map((row) => `${row && row.id}:${contentVersion(row)}`);
  const seen = stamp(expected.modules);
  const now = stamp(current);
  if (!set) { seen.sort(); now.sort(); }
  if (JSON.stringify(seen) !== JSON.stringify(now) || (set && expected.title !== set.title)) {
    throw ctx.fail(409, '그사이 다른 곳에서 퀴즈가 바뀌었습니다. 창을 닫고 다시 열어 주세요', 'expected', 'QUIZ_CHANGED');
  }
  const rows = Array.isArray(input.questions) ? input.questions : [];
  if (!rows.length) throw ctx.fail(400, '문제를 1개 이상 넣어 주세요', 'questions');
  const max = Math.max(QUIZ_SET_ITEMS_MAX, current.length);
  if (rows.length > max) throw ctx.fail(400, `문제는 ${max}개까지 넣을 수 있습니다`, 'questions');
  const before = { modules: structuredClone(ctx.workspace.modules), quizSets: structuredClone(ctx.workspace.quizSets), display: ctx.workspace.display, screens: structuredClone(ctx.workspace.screens), liveStyle: structuredClone(ctx.workspace.liveStyle) };
  try {
    const ids = [];
    rows.forEach((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw ctx.fail(400, '문제 내용을 확인하세요', `questions.${index}`);
      const { id, keep, type: ignoredType, expectedContentVersion: ignoredVersion, ...fields } = row;
      if (id && !current.some((item) => item.id === id)) throw ctx.fail(400, '이 퀴즈에 없는 문제입니다', `questions.${index}`);
      if (id && ids.includes(id)) throw ctx.fail(400, '같은 문제를 두 번 넣을 수 없습니다', `questions.${index}`);
      if (id && keep === true) { ids.push(id); return; }
      try {
        ids.push(saveModule(ctx, { ...fields, ...(id ? { id } : {}), type: 'quiz' }).body.module.id);
      } catch (error) {
        if (error && error.status) {
          error.message = `${index + 1}번 문제: ${error.message}`;
          error.field = error.field ? `questions.${index}.${error.field}` : `questions.${index}`;
        }
        throw error;
      }
    });
    const quizSet = set ? saveQuizSet(ctx, { id: set.id, title: input.title, moduleIds: ids }).body.quizSet : null;
    // 뺀 문제는 다른 퀴즈가 쓰지 않을 때만 지운다. 답이 있거나 다른 퀴즈로 진행 중인 문제는 deleteModules가 막는다.
    const dropped = current.map((item) => item.id).filter((id) => !ids.includes(id));
    const erase = dropped.filter((id) => !quizSets(ctx).some((item) => list(item.moduleIds).includes(id)));
    if (erase.length) {
      lowerFromScreens(ctx, (display) => erase.includes(display.moduleId));
      for (let at = 0; at < erase.length; at += 50) deleteModules(ctx, { ids: erase.slice(at, at + 50) });
    }
    if (!set) reorderModules(ctx, { ids });
    const modules = ids.map((id) => quizModules(ctx).find((item) => item.id === id));
    return { body: { modules, deleted: erase, ...(quizSet ? { quizSet } : {}) }, auditDetail: `${quizSet ? quizSet.title : '전체 문제'} · ${modules.length}문제` };
  } catch (error) {
    Object.assign(ctx.workspace, before);
    throw error;
  }
}

function updateModuleStatus(ctx, input) {
  const module = findModule(ctx, input.id);
  const status = ctx.clean(input.status, 16).toUpperCase();
  if (!['DRAFT', 'OPEN', 'CLOSED'].includes(status)) throw ctx.fail(400, '프로그램 상태를 선택하세요', 'status');
  // An output guard only rides with an opt-in stage start; alone it is forged.
  // A flag outside a valid poll/quiz OPEN start is rejected too: it must
  // never degrade silently into a plain status change.
  rejectForgedDisplayCombo(ctx, input);
  const stageStart = input.showOnScreen === true && status === 'OPEN' && (module.type === 'poll' || module.type === 'quiz');
  if (input.showOnScreen === true && !stageStart) {
    throw ctx.fail(400, '화면에 띄우기는 여는 투표·퀴즈에서만 함께 보낼 수 있습니다', 'showOnScreen');
  }
  if (stageStart) guardExpectedDisplay(ctx, input);
  // 닫거나 비공개로 돌리는 것은 기능을 꺼 둔 행사에서도 된다: 막으면 열린 채로 남아 행사를 보관할 수 없다.
  if (status === 'OPEN') featureEnabled(ctx, module.type);
  rejectDuringQuizLive(ctx, module);
  // A revealed quiz's answer is already public (phones and the venue screen
  // read `revealed`). Reopening or unpublishing it would accept answers while
  // the answer is showing, so the only way forward is a new quiz.
  if (module.type === 'quiz' && module.revealed === true && status !== 'CLOSED') {
    throw ctx.fail(409, '정답을 공개한 퀴즈는 다시 열 수 없습니다. 이어서 진행하려면 새 퀴즈를 만드세요', undefined, 'QUIZ_REVEALED');
  }
  // 응모를 마감하고 추첨을 한 뒤에 다시 응모를 받으면 이미 뽑은 결과가 공정하지 않게 된다.
  if (module.type === 'draw' && module.entryMode === 'ENTRY' && status !== 'CLOSED' && list(module.drawHistory).length) {
    throw ctx.fail(409, '추첨한 뒤에는 응모를 다시 받을 수 없습니다. 새 추첨을 만드세요', undefined, 'DRAW_ENTRY_CLOSED');
  }
  module.status = status;
  module.published = status !== 'DRAFT';
  // 받기를 그친 만족도 평가의 참여 안내는 TV에 남기지 않는다(늘 나오던 화면으로 돌아간다).
  if (module.type === 'survey' && status !== 'OPEN') lowerFromScreens(ctx, (shown) => shown.type === 'survey' && shown.moduleId === module.id);
  // Atomic start+display: the same confirmation opens the program and puts
  // it on the venue screen in one transaction and receipt, validated by the
  // display.set path verbatim. Without the flag the output is untouched.
  let display = null;
  if (stageStart) {
    const expectedDisplay = input.expectedDisplay !== undefined && input.expectedDisplay !== null
      ? input.expectedDisplay : undefined;
    display = setDisplay({ ...ctx, command: 'display.set' },
      { type: module.type, moduleId: module.id, ...(expectedDisplay ? { expectedDisplay } : {}) }).body.display;
  }
  return { body: { module, ...(display ? { display } : {}) } };
}

function revealQuiz(ctx, input) {
  const module = findModule(ctx, input.id);
  if (module.type !== 'quiz' || module.published !== true || !['OPEN', 'CLOSED'].includes(module.status)) {
    throw ctx.fail(404, '공개된 퀴즈를 선택하세요');
  }
  featureEnabled(ctx, 'quiz');
  rejectDuringQuizLive(ctx, module);
  rejectForgedDisplayCombo(ctx, input);
  module.status = 'CLOSED';
  module.revealed = true;
  // Opt-in stage touch (showOnScreen === true only): the confirmation that
  // reveals the answer can also put it on the venue screen in the SAME
  // transaction and receipt. display.set validation runs verbatim, so a
  // missing screen setup rolls the reveal back instead of leaving the quiz
  // half-published. The caller only offers this while display.set is allowed.
  if (input.showOnScreen === true) guardExpectedDisplay(ctx, input);
  let display = null;
  if (input.showOnScreen === true) {
    // The normal-change path compares the full snapshot, so a masked reveal
    // flips the scene but leaves the mask on (복원 stays explicit).
    const expectedDisplay = input.expectedDisplay !== undefined && input.expectedDisplay !== null
      ? input.expectedDisplay : undefined;
    display = setDisplay({ ...ctx, command: 'display.set' },
      { type: 'quiz', moduleId: module.id, ...(expectedDisplay ? { expectedDisplay } : {}) }).body.display;
  }
  return { body: { moduleId: module.id, revealed: true, ...(display ? { display } : {}) } };
}

const GRADE_MAX = 1000;

function gradeResponse(ctx, input) {
  const module = findModule(ctx, input.moduleId);
  if (module.type !== 'quiz') throw ctx.fail(400, '퀴즈 응답만 채점할 수 있습니다');
  featureEnabled(ctx, 'quiz');
  if (!['CORRECT', 'INCORRECT', 'AUTO'].includes(input.grade)) throw ctx.fail(400, '채점 결과를 선택하세요', 'grade');
  // One answer, or every person who wrote the same answer: all of them change or none does.
  const several = Object.hasOwn(input, 'responses');
  const wanted = several ? input.responses : [{ responseId: input.responseId, expectedGradeVersion: input.expectedGradeVersion }];
  if (!Array.isArray(wanted) || !wanted.length || wanted.length > GRADE_MAX || wanted.some((item) => !item || typeof item !== 'object') ||
      new Set(wanted.map((item) => item.responseId)).size !== wanted.length) {
    throw ctx.fail(400, '채점할 답을 확인하세요', 'responses');
  }
  const own = new Map(list(ctx.workspace.responses).filter((row) => row && row.moduleId === module.id).map((row) => [row.id, row]));
  const graded = wanted.map((item) => {
    const response = own.get(item.responseId);
    if (!response) throw ctx.fail(404, '채점할 응답을 찾을 수 없습니다');
    const version = Number.isSafeInteger(response.gradeVersion) ? response.gradeVersion : 0;
    if (!Number.isSafeInteger(item.expectedGradeVersion) || item.expectedGradeVersion !== version) throw ctx.fail(409, '채점 결과가 바뀌었습니다. 다시 불러온 뒤 확인하세요', undefined, 'GRADE_CHANGED');
    return response;
  });
  const results = graded.map((response) => {
    response.manualGrade = input.grade === 'AUTO' ? null : input.grade;
    response.gradeVersion = (Number.isSafeInteger(response.gradeVersion) ? response.gradeVersion : 0) + 1;
    response.gradedAt = ctx.now;
    response.gradedBy = ctx.actor.id;
    return { responseId: response.id, manualGrade: response.manualGrade, gradeVersion: response.gradeVersion };
  });
  return { body: several ? { moduleId: module.id, responses: results } : results[0] };
}

function submitResponse(ctx, input) {
  ensureAttendeeCanSubmit(ctx);
  const moduleId = ctx.clean(input.moduleId, 120);
  const module = findModule(ctx, moduleId);
  guardContentVersion(ctx, module, input);
  if (!RESPONSE_TYPES.has(module.type)) throw ctx.fail(400, '응답할 참여 콘텐츠를 확인하세요');
  requireModule(ctx, moduleId, module.type);
  if (list(ctx.workspace.responses).some((response) =>
    response.moduleId === module.id && response.participantId === ctx.participant.id
  )) throw ctx.fail(409, '이미 제출했습니다');

  let answer = input.answer;
  let ratings;
  let autoGrade;
  if (module.type === 'poll') {
    answer = ctx.clean(answer, 200);
    if (!module.options.includes(answer)) throw ctx.fail(400, '투표 항목을 선택하세요', 'answer');
  } else if (module.type === 'quiz') {
    answer = requireText(ctx, answer, '답변', 200, 'answer');
    if (module.quizKind === 'choice' && !list(module.options).includes(answer)) throw ctx.fail(400, '보기 중에서 고르세요', 'answer');
    autoGrade = gradeQuizAnswer(module, answer);
  } else {
    ratings = objectRatings(input.ratings);
    const questions = list(module.questions);
    if (!questions.length || questions.some((question) => {
      const value = Number(ratings[question]);
      return !Number.isInteger(value) || value < 1 || value > 5;
    }) || Object.keys(ratings).some((question) => !questions.includes(question))) {
      throw ctx.fail(400, '모든 만족도 항목을 1~5점으로 선택하세요', 'ratings');
    }
    answer = 'SUBMITTED';
  }
  const response = {
    id: ctx.commandId,
    moduleId: module.id,
    participantId: ctx.participant.id,
    answer,
    ...(input.expectedContentVersion !== undefined ? { contentVersion: input.expectedContentVersion } : {}),
    ...(ratings ? { ratings } : {}),
    comment: ctx.clean(input.comment, 1000),
    at: ctx.now,
  };
  ctx.workspace.responses.push(typeof autoGrade === 'boolean' ? { ...response, autoGrade } : response);
  // The grade stays server-side until the answer is revealed: the submit
  // reply (and its stored receipt) never carries it.
  return { status: 201, body: { response: { ...response } } };
}

function objectRatings(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

// Questions, posts and photos have no limit per person, and every one makes the event bigger for all others. Sixty of a kind
// in ten minutes is more than anyone writes; a phone that keeps sending stops there.
function ensureNotTooMany(ctx, items) {
  const since = Date.parse(ctx.now) - 10 * 60_000;
  const recent = list(items).filter((item) => item && item.participantId === ctx.participant.id && Date.parse(item.at) > since);
  if (recent.length >= 60) throw ctx.fail(409, '짧은 시간에 너무 많이 보냈습니다. 10분 뒤에 다시 보내 주세요', undefined, 'TOO_MANY_AT_ONCE');
}

function submitQuestion(ctx, input) {
  ensureAttendeeCanSubmit(ctx);
  // Check before the type gate so a Q&A converted to another type is a
  // definitive stale-context rejection, including after a lost response.
  guardContentVersion(ctx, findModule(ctx, input.moduleId), input);
  const module = requireModule(ctx, input.moduleId, 'qa');
  ensureNotTooMany(ctx, ctx.workspace.questions);
  const question = {
    id: ctx.commandId,
    moduleId: module.id,
    participantId: ctx.participant.id,
    name: String(ctx.participant.name || ''),
    text: requireText(ctx, input.text, '질문', 500, 'text'),
    ...(input.expectedContentVersion !== undefined ? { contentVersion: input.expectedContentVersion } : {}),
    answer: '',
    approved: false,
    likes: [],
    at: ctx.now,
  };
  ctx.workspace.questions.unshift(question);
  return { status: 201, body: { question: { ...question } } };
}

function manageQuestion(ctx, input) {
  const question = list(ctx.workspace.questions).find((item) => item.id === ctx.clean(input.id, 120));
  if (!question) throw ctx.fail(404, '질문을 찾을 수 없습니다');
  const module = findModule(ctx, question.moduleId);
  featureEnabled(ctx, 'qa');
  if (module.type !== 'qa') throw ctx.fail(409, 'Q&A 프로그램과 연결된 질문이 아닙니다');
  // New clients compare the complete state they reviewed. Older clients can
  // omit this field and retain the existing expectedText behavior below.
  if (input.expectedQuestion !== undefined) {
    const expected = input.expectedQuestion;
    if (!expected || typeof expected !== 'object' || Array.isArray(expected) ||
        typeof expected.text !== 'string' || typeof expected.answer !== 'string' || typeof expected.approved !== 'boolean') {
      throw ctx.fail(400, '검토한 질문과 답변 상태를 확인하세요', 'expectedQuestion');
    }
    if (expected.text !== String(question.text || '') || expected.answer !== String(question.answer || '') ||
        expected.approved !== (question.approved === true)) {
      throw ctx.fail(409, '그사이 질문이 바뀌었습니다. 바뀐 내용을 보고 다시 눌러 주세요',
        'expectedQuestion', 'QUESTION_MANAGEMENT_CHANGED');
    }
  }
  if (question.edited === true && input.expectedText !== question.text) {
    throw ctx.fail(409, '그사이 질문이 바뀌었습니다. 바뀐 내용을 보고 다시 눌러 주세요');
  }
  const answer = ctx.clean(input.answer, 500);
  // An answer is optional: the speaker often answers on stage, so a question
  // can go public (and on the venue board) with no written answer.
  question.answer = answer;
  question.approved = input.approved === true;
  return { body: { question } };
}

function editQuestion(ctx, input) {
  ensureAttendeeCanSubmit(ctx);
  const question = list(ctx.workspace.questions).find((item) => item && item.id === ctx.clean(input.id, 120));
  if (!question || question.participantId !== ctx.participant.id) throw ctx.fail(404, '질문을 찾을 수 없습니다');
  requireModule(ctx, question.moduleId, 'qa');
  const pendingId = question.pendingEdit && question.pendingEdit.id || '';
  if (input.expectedText !== question.text || input.expectedPendingId !== pendingId || input.expectedApproved !== (question.approved === true)) {
    throw ctx.fail(409, '그사이 질문이 바뀌었습니다. 바뀐 내용을 보고 다시 고쳐 주세요');
  }
  const text = requireText(ctx, input.text, '질문', 500, 'text');
  // A new submission supersedes the previous private decision.
  delete question.editRejection;
  if (question.approved === true) question.pendingEdit = { id: ctx.commandId, text };
  else {
    question.text = text;
    question.edited = true;
    delete question.pendingEdit;
  }
  return { body: { questionId: question.id, editId: ctx.commandId } };
}

function approveQuestionEdit(ctx, input) {
  const question = list(ctx.workspace.questions).find((item) => item && item.id === ctx.clean(input.id, 120));
  if (!question) throw ctx.fail(404, '질문을 찾을 수 없습니다');
  const module = findModule(ctx, question.moduleId);
  featureEnabled(ctx, 'qa');
  if (module.type !== 'qa') throw ctx.fail(409, 'Q&A 프로그램과 연결된 질문이 아닙니다');
  if (question.approved !== true || !question.pendingEdit || question.pendingEdit.id !== input.expectedEditId ||
      question.text !== input.expectedText || question.answer !== input.expectedAnswer) {
    throw ctx.fail(409, '그사이 질문이 바뀌었습니다. 바뀐 내용을 보고 다시 눌러 주세요');
  }
  question.text = question.pendingEdit.text;
  question.edited = true;
  delete question.pendingEdit;
  delete question.editRejection;
  return { body: { question } };
}

function rejectQuestionEdit(ctx, input) {
  const question = list(ctx.workspace.questions).find((item) => item && item.id === ctx.clean(input.id, 120));
  if (!question) throw ctx.fail(404, '질문을 찾을 수 없습니다');
  const module = findModule(ctx, question.moduleId);
  featureEnabled(ctx, 'qa');
  if (module.type !== 'qa') throw ctx.fail(409, 'Q&A 프로그램과 연결된 질문이 아닙니다');
  if (question.approved !== true || !question.pendingEdit || question.pendingEdit.id !== input.expectedEditId ||
      question.pendingEdit.text !== input.expectedNewText || question.text !== input.expectedText || question.answer !== input.expectedAnswer) {
    throw ctx.fail(409, '그사이 질문이 바뀌었습니다. 바뀐 내용을 보고 다시 눌러 주세요');
  }
  if (typeof input.reason !== 'string' || !input.reason.trim() || input.reason.trim().length > 300) {
    throw ctx.fail(400, '반려 사유를 300자 이내로 입력하세요', 'reason');
  }
  question.editRejection = { id: question.pendingEdit.id, text: question.pendingEdit.text,
    reason: input.reason.trim(), at: ctx.now, baseText: question.text };
  delete question.pendingEdit;
  return { body: { question } };
}

function toggleQuestionLike(ctx, input) {
  ensureAttendeeCanSubmit(ctx);
  const question = list(ctx.workspace.questions).find((item) =>
    item.id === ctx.clean(input.id, 120) && item.approved === true
  );
  if (!question) throw ctx.fail(404, '공개된 질문을 찾을 수 없습니다');
  const module = findModule(ctx, question.moduleId);
  if (module.type !== 'qa' || module.published !== true || module.status === 'DRAFT') {
    throw ctx.fail(409, '현재 공개 중인 Q&A가 아닙니다');
  }
  featureEnabled(ctx, 'qa');
  const guarded = Object.hasOwn(input, 'expectedLiked') || Object.hasOwn(input, 'liked') || Object.hasOwn(input, 'expectedQuestionText');
  if (guarded && (typeof input.expectedLiked !== 'boolean' || typeof input.liked !== 'boolean' ||
      typeof input.expectedQuestionText !== 'string' || input.expectedQuestionText.length > 1000)) {
    throw ctx.fail(400, '질문과 좋아요 상태를 확인한 뒤 다시 시도하세요', 'expectedQuestionText');
  }
  const questionText = typeof question.text === 'string' ? question.text : '';
  if (guarded && input.expectedQuestionText !== questionText) {
    throw ctx.fail(409, '질문 내용이 변경되었습니다. 최신 질문을 확인하세요', 'expectedQuestionText', 'QUESTION_LIKE_CONTEXT_CHANGED');
  }
  const currentLikes = list(question.likes);
  const wasLiked = currentLikes.includes(ctx.participant.id);
  if (guarded && input.expectedLiked !== wasLiked) {
    throw ctx.fail(409, '좋아요 상태가 변경되었습니다. 최신 상태를 확인하세요', 'expectedLiked', 'QUESTION_LIKE_CHANGED');
  }
  if (!Array.isArray(question.likes)) question.likes = [];
  const index = question.likes.indexOf(ctx.participant.id);
  if (guarded) {
    if (input.liked && index < 0) question.likes.push(ctx.participant.id);
    if (!input.liked && index >= 0) question.likes = question.likes.filter((id) => id !== ctx.participant.id);
  } else if (index >= 0) question.likes.splice(index, 1);
  else question.likes.push(ctx.participant.id);
  return { body: { questionId: question.id, liked: guarded ? input.liked : index < 0, likes: question.likes.length,
    ...(guarded ? { confirmedQuestionText: questionText } : {}) } };
}

// 콘솔의 「사진 받기」·「게시글 받기」를 끄면 새로 올리는 것을 받지 않는다(올라온 것은 그대로 보인다).
// 받는 프로그램을 만든 적이 없는 예전 행사는 지금처럼 기능만 켜져 있으면 받는다. 만들었다가 지운 행사는 다시 만들 때까지 받지 않는다.
function ensureReceiving(ctx, type) {
  const made = list(ctx.workspace.modules).filter((module) => module && module.type === type);
  if (made.length ? made.some((module) => module.published === true && module.status === 'OPEN') : !list(ctx.workspace.intakeRemoved).includes(type)) return;
  throw ctx.fail(409, `지금은 ${type === 'photo' ? '사진' : '게시글'}을 받지 않습니다`, undefined, type === 'photo' ? 'PHOTO_CLOSED' : 'BOARD_CLOSED');
}

// 콘솔은 화면에서 본 상태를 함께 보낸다: 그사이 다른 운영자가 처리했으면 그 결정을 뒤집지 않는다.
function guardModeration(ctx, item, input) {
  if (input.expectedStatus !== undefined && input.expectedStatus !== item.status) {
    throw ctx.fail(409, '다른 운영자가 먼저 처리했습니다. 지금 상태를 확인하세요', undefined, 'MODERATION_CHANGED');
  }
}

async function submitPhoto(ctx, input) {
  ensureAttendeeCanSubmit(ctx);
  featureEnabled(ctx, 'photo');
  ensureReceiving(ctx, 'photo');
  ensureNotTooMany(ctx, ctx.workspace.photos);
  const image = await ctx.resolveFile(input.image, {
    eventId: ctx.event.id,
    contentTypes: ['image/png', 'image/jpeg', 'image/webp'],
    maxBytes: 600000,
  });
  const photo = {
    id: ctx.commandId,
    participantId: ctx.participant.id,
    name: String(ctx.participant.name || ''),
    image,
    caption: requireText(ctx, input.caption, '사진 설명', 300, 'caption'),
    status: 'PENDING',
    at: ctx.now,
  };
  ctx.workspace.photos.unshift(photo);
  return { status: 201, body: { photo: { ...photo } } };
}

function moderatePhoto(ctx, input) {
  const photo = list(ctx.workspace.photos).find((item) => item.id === ctx.clean(input.id, 120));
  const status = ctx.clean(input.status, 16).toUpperCase();
  if (!photo || !['PENDING', 'APPROVED', 'HIDDEN'].includes(status)) {
    throw ctx.fail(400, '사진과 처리 상태를 확인하세요');
  }
  // 숨기는 것은 기능을 꺼 둔 행사에서도 된다.
  if (status === 'APPROVED') featureEnabled(ctx, 'photo');
  guardModeration(ctx, photo, input);
  photo.status = status;
  return { body: { photo: { ...photo } } };
}

function submitPost(ctx, input) {
  ensureAttendeeCanSubmit(ctx);
  featureEnabled(ctx, 'board');
  ensureReceiving(ctx, 'board');
  ensureNotTooMany(ctx, ctx.workspace.posts);
  const post = {
    id: ctx.commandId,
    participantId: ctx.participant.id,
    name: String(ctx.participant.name || ''),
    body: requireText(ctx, input.body, '게시글', 500, 'body'),
    status: 'PENDING',
    at: ctx.now,
  };
  ctx.workspace.posts.unshift(post);
  return { status: 201, body: { post: { ...post } } };
}

function moderatePost(ctx, input) {
  const post = list(ctx.workspace.posts).find((item) => item.id === ctx.clean(input.id, 120));
  const status = ctx.clean(input.status, 16).toUpperCase();
  if (!post || !['APPROVED', 'HIDDEN'].includes(status)) throw ctx.fail(400, '게시글과 처리 상태를 확인하세요');
  if (status === 'APPROVED') featureEnabled(ctx, 'board');
  guardModeration(ctx, post, input);
  post.status = status;
  return { body: { post: { ...post } } };
}

function enterDraw(ctx, input) {
  ensureAttendeeCanSubmit(ctx);
  const module = findModule(ctx, input.moduleId);
  if (module.type !== 'draw' || module.entryMode !== 'ENTRY') throw ctx.fail(400, '응모할 수 있는 추첨이 아닙니다');
  featureEnabled(ctx, 'draw');
  if (module.published !== true || module.status !== 'OPEN') throw ctx.fail(409, '지금은 응모를 받지 않습니다', undefined, 'DRAW_ENTRY_CLOSED');
  if (!Array.isArray(ctx.workspace.drawEntries)) ctx.workspace.drawEntries = [];
  if (ctx.workspace.drawEntries.some((entry) => entry && entry.moduleId === module.id && entry.participantId === ctx.participant.id)) {
    throw ctx.fail(409, '이미 응모했습니다');
  }
  const entry = { id: ctx.commandId, moduleId: module.id, participantId: ctx.participant.id, at: ctx.now };
  ctx.workspace.drawEntries.push(entry);
  return { status: 201, body: { entry: { ...entry } } };
}

function draw(ctx, input) {
  featureEnabled(ctx, 'draw');
  const module = findModule(ctx, input.id);
  const entryDraw = module.type === 'draw' && module.entryMode === 'ENTRY';
  if (module.type !== 'draw' || module.published !== true || module.status !== (entryDraw ? 'CLOSED' : 'OPEN')) {
    throw ctx.fail(409, entryDraw ? '응모를 마감한 뒤 추첨하세요' : '진행 중인 추첨을 선택하세요');
  }
  const count = Number(input.count);
  if (!Number.isInteger(count) || count < 1 || count > 20) throw ctx.fail(400, '당첨 인원은 1~20명으로 입력하세요', 'count');
  if (!Array.isArray(module.drawHistory)) module.drawHistory = [];
  const previous = legacyWinnerIds(module);
  const pool = (entryDraw ? entryDrawCandidates(ctx.workspace, module.id) : presentDrawCandidates(ctx.workspace)).filter((person) => !previous.has(person.id));
  const poolCount = pool.length;
  if (poolCount < count) throw ctx.fail(409, entryDraw ? '미당첨 응모 참가자가 부족합니다' : '미당첨 입장 참가자가 부족합니다');
  const winners = [];
  while (winners.length < count) {
    const index = crypto.randomInt(pool.length);
    const [person] = pool.splice(index, 1);
    winners.push({ id: person.id, name: String(person.name || ''), company: String(person.company || '') });
  }
  const result = { id: ctx.commandId, winners, at: ctx.now, poolCount, published: false };
  module.drawHistory.unshift(result);
  return { body: { winners, poolCount, draw: { ...result } } };
}

function publishDraw(ctx, input) {
  featureEnabled(ctx, 'draw');
  const module = findModule(ctx, input.id);
  const result = list(module.drawHistory)[0];
  if (module.type !== 'draw' || !result) throw ctx.fail(409, '럭키드로우 결과가 없습니다');
  if (input.expectedDrawId !== undefined) {
    const expected = ctx.clean(input.expectedDrawId, 120);
    if (typeof input.expectedDrawId !== 'string' || !expected || expected !== input.expectedDrawId) {
      throw ctx.fail(400, '검토한 럭키드로우 결과를 확인하세요', 'expectedDrawId');
    }
    if (result.id !== expected) {
      throw ctx.fail(409, '럭키드로우 결과가 바뀌었습니다. 최신 결과를 검토한 뒤 공개하세요', 'expectedDrawId');
    }
  }
  result.published = true;
  return { body: { draw: { ...result } } };
}

function displayTypeOf(ctx, input) {
  const type = ctx.clean(input.type, 20).toLowerCase();
  if (!['idle', 'notice', 'poll', 'draw', 'quiz', 'qa', 'survey', 'roulette', 'vote', 'photo', 'scene', 'quizrank'].includes(type)) {
    throw ctx.fail(400, '출력 종류를 선택하세요', 'type');
  }
  // `ready` only describes a draw program's pre-result scene.
  if ((input.ready !== undefined || input.programId !== undefined) && type !== 'draw') {
    throw ctx.fail(400, '준비 화면은 럭키드로우 프로그램에만 쓸 수 있습니다', 'ready');
  }
  return type;
}

// 대형 화면에 올릴 대상(출력 종류·공지·프로그램·추첨 결과)이 지금 올릴 수 있는 것인지 검증한다.
// 마스크(hidden)와 시각(at)은 다루지 않고 쓰지도 않는다. display.set(행사 대형 화면)과
// screen.content.set(독립 스크린)이 같은 규칙을 쓰도록 쓰기에서 분리했다.
// 반환 키 순서는 예전 display.set이 만들던 순서와 같다: type, moduleId, noticeId, [ready, programId | drawId].
function resolveDisplayTarget(ctx, input) {
  const type = displayTypeOf(ctx, input);
  const target = { type, moduleId: null, noticeId: null };
  if (type === 'notice') {
    const ids = input.noticeIds === undefined ? [input.noticeId] : input.noticeIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > NOTICES_ON_SCREEN_MAX) throw ctx.fail(400, `한 화면에는 공지를 ${NOTICES_ON_SCREEN_MAX}개까지 띄울 수 있습니다`, 'noticeIds');
    const chosen = [...new Set(ids.map((id) => ctx.clean(id, 120)))].map((id) => list(ctx.workspace.notices).find((item) => item.id === id && item.published === true));
    if (chosen.some((notice) => !notice)) throw ctx.fail(404, '게시한 공지를 선택하세요');
    Object.assign(target, noticeTarget(chosen.map((notice) => notice.id)));
  } else if (type === 'scene') {
    const scene = sceneRules.storedScenes(ctx.workspace.screenScenes).find((item) => item.id === ctx.clean(input.sceneId, 120));
    if (!scene) throw ctx.fail(404, '띄울 장면을 찾을 수 없습니다', 'sceneId');
    target.sceneId = scene.id;
  } else if (['poll', 'draw', 'quiz', 'qa', 'survey'].includes(type)) {
    const module = findModule(ctx, input.moduleId);
    if (module.type !== type || module.published !== true || !list(ctx.event.features).includes(type)) {
      throw ctx.fail(409, '공개된 프로그램을 선택하세요');
    }
    if (type === 'draw') {
      const history = list(module.drawHistory);
      if (input.ready !== undefined) {
        // READY scene: the stage waits for the first (or next) draw of one open
        // program of THIS event, so no published result is required. The program
        // must belong to this module and still have seats to draw.
        if (input.ready !== true || input.drawId !== undefined) throw ctx.fail(400, '준비 화면 요청을 확인하세요', 'ready');
        const programId = ctx.clean(input.programId, 120);
        const program = programId ? list(ctx.workspace.drawPrograms).find((item) => item && item.id === programId) : null;
        if (!program || program.moduleId !== module.id) throw ctx.fail(404, '럭키드로우 프로그램을 찾을 수 없습니다', 'programId');
        const active = list(program.winners).filter((winner) => winner && !winner.cancelled).length;
        // 응모한 사람 중에서 뽑는 추첨은 응모를 마감한 뒤에도(CLOSED) 이 화면에서 뽑기를 기다린다.
        const waiting = module.status === 'OPEN' || (program.requireEntry === true && module.status === 'CLOSED');
        if (!waiting || program.status !== 'OPEN' || active >= program.quota) {
          throw ctx.fail(409, '진행 중인 럭키드로우 프로그램을 선택하세요', 'programId');
        }
        target.ready = true;
        target.programId = program.id;
      } else if (input.drawId !== undefined) {
        const drawId = ctx.clean(input.drawId, 120);
        if (typeof input.drawId !== 'string' || !drawId || drawId !== input.drawId) {
          throw ctx.fail(400, '출력할 럭키드로우 결과를 확인하세요', 'drawId');
        }
        if (module.status === 'DRAFT' || !history.some((row) => row?.id === drawId && row.published === true)) {
          throw ctx.fail(409, '선택한 럭키드로우 결과가 바뀌었습니다. 최신 출력 목록을 확인하세요', 'drawId');
        }
        target.drawId = drawId;
      } else if (!history.some((row) => row?.published === true)) {
        // 결과가 아직 없는 간단 추첨은 참여 안내 장면(응모 받는 중 → 응모 마감)으로 띄운다. 무대 추첨 프로그램은 위의 ready 장면을 쓴다.
        const staged = list(ctx.workspace.drawPrograms).some((item) => item && item.moduleId === module.id);
        const waiting = module.status === 'OPEN' || (module.status === 'CLOSED' && module.entryMode === 'ENTRY');
        if (staged || !waiting) throw ctx.fail(409, '럭키드로우 결과를 먼저 공개하세요');
      }
    }
    // A quiz has two on-air scenes from one output: the problem scene while it
    // is open for responses, the answer scene once revealed. A closed,
    // unrevealed quiz is neither (participation is over, answers not public).
    if (type === 'quiz' && module.revealed !== true && module.status !== 'OPEN') throw ctx.fail(409, '진행 중인 퀴즈를 선택하세요');
    // The board shows the selected program's approved questions. While it takes questions it can go up before the first
    // approval (the board then asks for questions with the join QR); once closed it needs an approved one of its own.
    if (type === 'qa' && module.status !== 'OPEN' && !list(ctx.workspace.questions).some((question) => question && question.approved === true && question.moduleId === module.id)) {
      throw ctx.fail(409, '공개 승인된 질문이 없습니다');
    }
    // 만족도 평가는 받는 동안만 참여 QR과 함께 띄운다. 결과는 TV에 나오지 않는다.
    if (type === 'survey' && module.status !== 'OPEN') throw ctx.fail(409, '받고 있는 만족도 평가만 띄울 수 있습니다');
    target.moduleId = module.id;
  } else if (type === 'roulette') {
    // 룰렛은 참가자가 휴대폰에서 돌리고, 연결한 TV 앞에서도 돌린다(server/screen-press.js). 여러 개면 어느 룰렛인지 rouletteId로 받는다.
    featureEnabled(ctx, 'draw');
    const wheelId = ctx.clean(input.rouletteId, 120);
    const wheel = wheelOf(ctx.workspace, wheelId);
    if (wheelId && !wheel) throw ctx.fail(404, '띄울 룰렛을 찾을 수 없습니다', 'rouletteId');
    if (!wheel || wheel.config.status !== 'OPEN') throw ctx.fail(409, '룰렛을 연 뒤에 띄울 수 있습니다');
    if (wheel.id) target.rouletteId = wheel.id;
  } else if (type === 'vote') {
    // 여러 개 고르는 투표: 받는 동안은 참여 안내, 결과를 공개한 뒤에는 득표가 나온다.
    featureEnabled(ctx, 'poll');
    const vote = ctx.workspace.voteConfig;
    if (!vote || !list(ctx.workspace.teams).length || (vote.status !== 'OPEN' && vote.resultsPublished !== true)) throw ctx.fail(409, '투표를 연 뒤에 띄울 수 있습니다');
  } else if (type === 'quizrank') {
    // 퀴즈 순위 공개: 서버 순위 규칙(server/quiz-score.js)으로 한 명이라도 줄 세워질 때만 띄운다. setId를 주면 그 퀴즈의 문제만 센다.
    featureEnabled(ctx, 'quiz');
    const setId = ctx.clean(input.setId, 120);
    const set = setId ? quizSets(ctx).find((item) => item.id === setId) : null;
    if (setId && !set) throw ctx.fail(404, '순위를 띄울 퀴즈를 찾을 수 없습니다', 'setId');
    if (set) target.setId = set.id;
    if (!quizRanking(ctx.workspace, set ? list(set.moduleIds) : undefined).rows.length) throw ctx.fail(409, '아직 퀴즈 순위가 없습니다. 정답이 있는 퀴즈에 응답이 모이면 띄울 수 있습니다', undefined, 'QUIZ_RANK_EMPTY');
  } else if (type === 'photo') {
    featureEnabled(ctx, 'photo');
    if (!list(ctx.workspace.photos).some((photo) => photo.status === 'APPROVED')) {
      throw ctx.fail(409, '공개 승인한 사진이 없습니다');
    }
  }
  return target;
}

function setDisplay(ctx, input) {
  featureEnabled(ctx, 'screen');
  // A mask-only change hides or restores the same target untouched. It
  // carries no target keys by shape, so it branches before the type check:
  // the target is preserved from the stored output, never from the request.
  // The frozen snapshot is mandatory here and compared whole (target plus
  // hidden and at), so a stale hide/restore answers 409 instead of racing
  // a concurrent output change.
  if (input.hidden !== undefined && Object.keys(input).every((key) => ['hidden', 'expectedDisplay', 'at'].includes(key))) {
    if (input.expectedDisplay === undefined || input.expectedDisplay === null) {
      throw ctx.fail(400, '확인한 대형 화면 정보를 다시 불러오세요', 'expectedDisplay');
    }
    if (typeof input.hidden !== 'boolean') throw ctx.fail(400, '가리기 설정을 확인하세요', 'hidden');
    guardExpectedDisplay(ctx, input);
    const previous = ctx.workspace.display !== null && typeof ctx.workspace.display === 'object' &&
      !Array.isArray(ctx.workspace.display) ? ctx.workspace.display : {};
    const text = (value) => (typeof value === 'string' ? value : '');
    const display = { type: typeof previous.type === 'string' ? previous.type : 'idle', moduleId: null, noticeId: null, at: ctx.now };
    if (display.type === 'notice') Object.assign(display, noticeTarget(noticeIdsOf(previous)));
    if (display.type === 'scene') display.sceneId = text(previous.sceneId);
    if (display.type === 'quizrank' && text(previous.setId)) display.setId = text(previous.setId);
    if (display.type === 'roulette' && text(previous.rouletteId)) display.rouletteId = text(previous.rouletteId);
    if (['poll', 'draw', 'quiz', 'qa', 'survey'].includes(display.type)) display.moduleId = text(previous.moduleId) || null;
    if (display.type === 'draw') display.drawId = text(previous.drawId) || null;
    // A ready scene (no result yet) keeps its program through hide/restore.
    if (display.type === 'draw' && previous.ready === true && !display.drawId) {
      display.ready = true;
      display.programId = text(previous.programId);
    }
    if (input.hidden === true) display.hidden = true;
    if (display.type !== 'draw') delete display.drawId;
    ctx.workspace.display = display;
    return { body: { display } };
  }
  const type = displayTypeOf(ctx, input);
  // A mask flag outside the mask-only shape is a forged combo, not a target change.
  if (input.hidden !== undefined) throw ctx.fail(400, '가리기는 화면 가리기/복원으로만 보낼 수 있습니다', 'hidden');
  // Linked writes (coupled reveal/draw) forward the frozen output the
  // operator reviewed; a concurrent change or forged body answers 409.
  if (input.expectedDisplay !== undefined && input.expectedDisplay !== null) guardExpectedDisplay(ctx, input);
  const previous = ctx.workspace.display !== null && typeof ctx.workspace.display === 'object' &&
    !Array.isArray(ctx.workspace.display) ? ctx.workspace.display : {};
  const previousHidden = previous.hidden === true;
  const display = { type, moduleId: null, noticeId: null, at: ctx.now };
  // Normal changes keep the current mask: switching the target never
  // unhides the board by itself (복원 is the explicit unmask above).
  // The key stays absent unless masking, like legacy rows.
  if (previousHidden) display.hidden = true;
  const live = quizLive(ctx);
  const run = live && live.active === true ? live : null;
  // 진행 중인 퀴즈는 문제를 고르지 않고 띄운다. 아직 시작 전이면 「곧 시작합니다」가, 아니면 지금 문제가 나온다.
  if (run && type === 'quiz' && input.moduleId === undefined) {
    featureEnabled(ctx, 'quiz');
    display.moduleId = run.phase === 'INTRO' ? null : run.moduleIds[run.index] || null;
  } else Object.assign(display, resolveDisplayTarget(ctx, input));
  // 이 진행이 행사 대형 화면을 쓰는지는 마지막에 고른 대로다. 퀴즈를 띄우면 다음 문제도 여기에 나오고 끝나면 돌려준다.
  // 퀴즈를 내리면 다음 문제에서 저절로 다시 뜨지 않는다. 공지처럼 그 위에 잠깐 띄운 것은 다음 문제에서 퀴즈로 바뀐다.
  const ofRun = (shown) => run !== null && shown.type === 'quiz' && (!shown.moduleId || run.moduleIds.includes(shown.moduleId));
  if (ofRun(display)) run.showOnMain = true;
  else if (type === 'idle' && ofRun(previous)) run.showOnMain = false;
  ctx.workspace.display = display;
  return { body: { display } };
}

// ---- 전광판 장면: 정해진 모양을 고르고 칸을 채워 만든 화면 ---------------------------------

function sceneList(ctx) {
  return sceneRules.storedScenes(ctx.workspace.screenScenes);
}

function sceneText(ctx, value, max, label, field, required) {
  const textValue = ctx.clean(value, max + 1).replace(/\r\n/g, '\n');
  if (Array.from(textValue).length > max) throw ctx.fail(400, `${label}${eunParticle(label)} ${max}자까지 쓸 수 있습니다`, field);
  if (required && !textValue) throw ctx.fail(400, `${label}${eulParticle(label)} 입력하세요`, field);
  return textValue;
}

async function saveScene(ctx, input) {
  featureEnabled(ctx, 'screen');
  const all = sceneList(ctx);
  const wantedId = ctx.clean(input.id, 120);
  const old = wantedId ? all.find((item) => item.id === wantedId) : null;
  if (wantedId && !old) throw ctx.fail(404, '장면을 찾을 수 없습니다', 'id');
  if (old) {
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw ctx.fail(400, '확인한 장면을 다시 불러오세요', 'expectedRevision');
    if (input.expectedRevision !== old.revision) throw ctx.fail(409, '장면이 다른 곳에서 바뀌었습니다. 최신 내용을 확인한 뒤 다시 저장하세요', 'expectedRevision', 'SCENE_CHANGED');
  } else if (all.length >= sceneRules.SCENES_MAX) {
    throw ctx.fail(400, `장면은 ${sceneRules.SCENES_MAX}개까지 만들 수 있습니다`, 'id');
  }
  const template = ctx.clean(input.template, 20) || (Object.hasOwn(input, 'elements') ? 'blank' : '');
  if (!sceneRules.TEMPLATES.includes(template)) throw ctx.fail(400, '장면 모양을 선택하세요', 'template');
  // 2026-12-22 owner: 요소로 만든 장면. 이름은 비어 있어도 되고(첫 글에서 따온다), 배경색만 같은 규칙이다.
  if (Object.hasOwn(input, 'elements')) return saveFreeScene(ctx, input, all, old, template);
  if (template === 'blank') throw ctx.fail(400, '장면 모양을 선택하세요', 'template');
  const title = sceneText(ctx, input.title, sceneRules.TITLE_MAX, '큰 제목', 'title', template !== 'image');
  const body = sceneText(ctx, input.body, sceneRules.BODY_MAX, '설명 문구', 'body', false);
  const background = input.background === undefined || input.background === null || input.background === ''
    ? sceneRules.DEFAULT_BACKGROUND : input.background;
  if (typeof background !== 'string' || !sceneRules.COLOR.test(background)) throw ctx.fail(400, '배경색은 #RRGGBB 형식으로 입력하세요', 'background');
  let image = old ? old.image : null;
  if (Object.hasOwn(input, 'image')) {
    image = input.image === null ? null : await ctx.resolveFile(input.image, {
      eventId: ctx.event.id,
      contentTypes: ['image/png', 'image/jpeg'],
      maxBytes: 499999,
    });
  }
  if (template === 'image' && !image) throw ctx.fail(400, '이미지 전체 장면은 그림을 올려야 합니다', 'image');
  const showInput = input.show && typeof input.show === 'object' && !Array.isArray(input.show) ? input.show : {};
  for (const key of Object.keys(showInput)) {
    if (!sceneRules.TOGGLES.includes(key) || typeof showInput[key] !== 'boolean') throw ctx.fail(400, '보일 항목을 확인하세요', 'show');
  }
  const show = Object.fromEntries(sceneRules.TOGGLES.map((key) => [key, showInput[key] === true]));
  const scene = {
    id: old ? old.id : ctx.makeId('scene'),
    template, title, body, background: background.toLowerCase(), image, show,
    revision: old ? old.revision + 1 : 1,
    updatedAt: ctx.now,
  };
  ctx.workspace.screenScenes = old ? all.map((item) => (item.id === scene.id ? scene : item)) : [...all, scene];
  return { status: old ? 200 : 201, body: { scene } };
}

async function saveFreeScene(ctx, input, all, old, template) {
  const elements = await sceneRules.normalizeSceneElements(ctx, input.elements);
  const background = input.background === undefined || input.background === null || input.background === ''
    ? sceneRules.DEFAULT_BACKGROUND : input.background;
  if (typeof background !== 'string' || !sceneRules.COLOR.test(background)) throw ctx.fail(400, '배경색은 #RRGGBB 형식으로 입력하세요', 'background');
  const given = input.title === undefined || input.title === null ? '' : sceneText(ctx, input.title, sceneRules.TITLE_MAX, '장면 이름', 'title', false);
  const scene = {
    id: old ? old.id : ctx.makeId('scene'),
    template,
    title: sceneElementRules.sceneName(given, elements),
    body: '',
    background: background.toLowerCase(),
    image: null,
    show: Object.fromEntries(sceneRules.TOGGLES.map((key) => [key, false])),
    elements,
    revision: old ? old.revision + 1 : 1,
    updatedAt: ctx.now,
  };
  ctx.workspace.screenScenes = old ? all.map((item) => (item.id === scene.id ? scene : item)) : [...all, scene];
  return { status: old ? 200 : 201, body: { scene: sceneRules.storedScene(scene) } };
}

// 장면 목록의 순서를 바꾼다. order 는 지금 저장된 장면 id 전부를 한 번씩 담아야 한다(그 사이에 만들거나 지운 장면이 있으면 409).
function reorderScenes(ctx, input) {
  featureEnabled(ctx, 'screen');
  const all = sceneList(ctx);
  const order = Array.isArray(input.order) ? input.order.map((id) => (typeof id === 'string' ? id : '')) : null;
  if (!order || order.some((id) => !id) || new Set(order).size !== order.length) throw ctx.fail(400, '장면 순서를 확인하세요', 'order');
  const known = new Set(all.map((item) => item.id));
  if (order.length !== all.length || order.some((id) => !known.has(id))) {
    throw ctx.fail(409, '장면 목록이 다른 곳에서 바뀌었습니다. 최신 목록을 확인한 뒤 다시 옮기세요', 'order', 'SCENE_CHANGED');
  }
  const byId = new Map(all.map((item) => [item.id, item]));
  // 저장된 원본을 그대로 옮긴다(revision 은 장면 내용의 것이라 그대로).
  const raw = Array.isArray(ctx.workspace.screenScenes) ? ctx.workspace.screenScenes : [];
  const rawById = new Map(raw.map((item) => [item && item.id, item]));
  ctx.workspace.screenScenes = order.map((id) => rawById.get(id) || byId.get(id));
  return { body: { order } };
}

function deleteScene(ctx, input) {
  featureEnabled(ctx, 'screen');
  const all = sceneList(ctx);
  const id = ctx.clean(input.id, 120);
  const scene = all.find((item) => item.id === id);
  if (!scene) throw ctx.fail(404, '장면을 찾을 수 없습니다', 'id');
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw ctx.fail(400, '확인한 장면을 다시 불러오세요', 'expectedRevision');
  if (input.expectedRevision !== scene.revision) throw ctx.fail(409, '장면이 다른 곳에서 바뀌었습니다. 최신 내용을 확인한 뒤 다시 지우세요', 'expectedRevision', 'SCENE_CHANGED');
  ctx.workspace.screenScenes = all.filter((item) => item.id !== id);
  // 지금 화면에 올라 있으면 기본 안내로, 라이브 진행 순서에 있으면 함께 뺀다(남기면 없는 항목을 가리킨다).
  lowerFromScreens(ctx, (shown) => shown.type === 'scene' && shown.sceneId === id);
  if (ctx.workspace.liveRun) {
    const key = `scene:${id}`;
    const run = liveRun.storedLiveRun(ctx.workspace.liveRun);
    ctx.workspace.liveRun = {
      revision: run.revision + 1,
      order: run.order.filter((item) => item !== key),
      current: run.current === key ? null : run.current,
      done: run.done.filter((item) => item !== key),
    };
  }
  return { body: { id } };
}

// ---- Quiz: ordering, deletion, settings, live progression -----------------

function quizModules(ctx) {
  return list(ctx.workspace.modules).filter((item) => item && item.type === 'quiz');
}

function nextQuizOrder(ctx) {
  return quizModules(ctx).reduce((max, item) => (Number.isSafeInteger(item.order) && item.order > max ? item.order : max), 0) + 1;
}

function quizLive(ctx) {
  const live = ctx.workspace.quizLive;
  return live && typeof live === 'object' && !Array.isArray(live) ? live : null;
}

function rejectDuringQuizLive(ctx, module) {
  const live = quizLive(ctx);
  if (module.type === 'quiz' && live && live.active === true) {
    throw ctx.fail(409, '퀴즈 진행 중에는 진행 패널에서 단계를 넘겨 주세요', undefined, 'QUIZ_LIVE_ACTIVE');
  }
}

// Back to the idle board without lifting a mask the operator put on it.
function idleDisplay(previous) {
  return { type: 'idle', moduleId: null, ...(previous && previous.hidden === true ? { hidden: true } : {}) };
}

function deleteModules(ctx, input) {
  featureEnabled(ctx, 'quiz');
  const ids = Array.isArray(input.ids) ? [...new Set(input.ids.map((id) => ctx.clean(id, 120)).filter(Boolean))] : [];
  if (!ids.length || ids.length > 50) throw ctx.fail(400, '삭제할 문항을 선택하세요', 'ids');
  const live = quizLive(ctx);
  for (const id of ids) {
    const module = findModule(ctx, id);
    if (module.type !== 'quiz') throw ctx.fail(400, '퀴즈 문항만 삭제할 수 있습니다', 'ids');
    if (list(ctx.workspace.responses).some((response) => response && response.moduleId === id)) {
      throw ctx.fail(409, '응답이 접수된 문항은 삭제할 수 없습니다', 'ids', 'QUIZ_HAS_RESPONSES');
    }
    if (live && live.active === true && list(live.moduleIds).includes(id)) {
      throw ctx.fail(409, '진행 중인 퀴즈의 문항은 삭제할 수 없습니다', 'ids', 'QUIZ_LIVE_ACTIVE');
    }
  }
  const drop = new Set(ids);
  ctx.workspace.modules = list(ctx.workspace.modules).filter((item) => !(item && drop.has(item.id)));
  // A set never points at a deleted question; one left empty stays (it just cannot be started).
  if (Array.isArray(ctx.workspace.quizSets)) {
    ctx.workspace.quizSets = ctx.workspace.quizSets.map((set) => (set && Array.isArray(set.moduleIds)
      ? { ...set, moduleIds: set.moduleIds.filter((id) => !drop.has(id)) } : set));
  }
  const display = ctx.workspace.display;
  if (display && drop.has(display.moduleId)) ctx.workspace.display = idleDisplay(display);
  pruneLiveStyle(ctx.workspace);
  return { body: { deleted: ids } };
}

// ---- 라이브 이벤트 하나 삭제(owner 2026-12-22) ------------------------------------------
// 모든 종류(투표·퀴즈·Q&A·만족도·간단 추첨·사진·게시판)를 하나씩 지운다. 함께 지우는 것은 그 프로그램의 응답·응모·질문과
// 추첨 기록이다. 이미 만든 경품 지급 기록과 확정한 보고서(스냅샷)는 그대로 남는다. 라이브 진행 순서에서도 뺀다.
// 2026-12-22 owner(뒤집음): 대형 화면에 띄운 것·진행 중인 것도 지울 수 있다. 같은 명령(한 트랜잭션) 안에서 화면에서 내리고
// (행사 대형 화면은 대기 화면, TV는 그 전에 늘 나오던 화면), 진행 중인 퀴즈는 끝낸 뒤 지운다.
const MODULE_TYPE_NAMES = { poll: '투표', quiz: '퀴즈', qa: 'Q&A', draw: '추첨', survey: '만족도 평가', photo: '사진', board: '게시판' };

// 삭제할 대상이 화면에 떠 있으면 같은 트랜잭션에서 내린다: 행사 대형 화면은 대기 화면(가림은 그대로), TV(독립 스크린)는
// 그 전에 늘 나오던 화면으로 돌린다(server/screen-content.js, 개정 번호도 올라 낡은 요청이 409로 멈춘다).
function lowerFromScreens(ctx, matches) {
  let main = false;
  const shown = ctx.workspace.display;
  if (shown && typeof shown === 'object' && shown.type && shown.type !== 'idle' && matches(shown)) {
    ctx.workspace.display = { ...idleDisplay(shown), noticeId: null, at: ctx.now };
    main = true;
  }
  let screens = 0;
  for (const screen of list(ctx.workspace.screens)) {
    if (!screen || typeof screen !== 'object' || screen.deletedAt || screen.revokedAt) continue;
    const content = screen.content;
    if (!content || content.kind !== 'program' || !content.display || !matches(content.display)) continue;
    returnToBase(screen, ctx.now);
    screens += 1;
  }
  return { main, screens };
}

function removeModule(ctx, input) {
  const module = findModule(ctx, input.id);
  const id = module.id;
  const name = MODULE_TYPE_NAMES[module.type] || '프로그램';
  if (module.type === 'draw' && list(ctx.workspace.drawPrograms).some((program) => program && program.moduleId === id)) {
    throw ctx.fail(409, '무대 럭키드로우에 연결된 추첨입니다. 그 럭키드로우를 삭제하세요', 'id', 'MODULE_LINKED_PROGRAM');
  }
  const wasOpen = module.status === 'OPEN';
  // 진행 중인 퀴즈가 이 문항을 쓰면 퀴즈 진행을 끝낸다(quiz.live.end와 같은 정리: 열린 문항 마감, 퀴즈 스크린 되돌리기).
  const live = quizLive(ctx);
  let quizEnded = false;
  if (module.type === 'quiz' && live && live.active === true && list(live.moduleIds).includes(id)) {
    for (const quizId of list(live.moduleIds)) {
      const quiz = list(ctx.workspace.modules).find((item) => item && item.id === quizId);
      if (quiz && quiz.status === 'OPEN') quiz.status = 'CLOSED';
    }
    releaseQuizScreens(ctx, live);
    live.active = false;
    live.phase = 'END';
    live.updatedAt = ctx.now;
    live.revision = (Number.isSafeInteger(live.revision) ? live.revision : 0) + 1;
    quizEnded = true;
  }
  const lowered = lowerFromScreens(ctx, (display) => display.moduleId === id);
  const mine = (row) => row && row.moduleId === id;
  const removed = {
    responses: list(ctx.workspace.responses).filter(mine).length,
    entries: list(ctx.workspace.drawEntries).filter(mine).length,
    questions: list(ctx.workspace.questions).filter(mine).length,
    draws: list(module.drawHistory).length,
  };
  ctx.workspace.modules = list(ctx.workspace.modules).filter((item) => !(item && item.id === id));
  // 지웠다는 표시가 없으면 「만든 적 없는 행사」로 읽혀 닫아 둔 접수가 다시 열린다(ensureReceiving).
  if (['photo', 'board'].includes(module.type)) ctx.workspace.intakeRemoved = [...new Set([...list(ctx.workspace.intakeRemoved), module.type])];
  if (Array.isArray(ctx.workspace.responses)) ctx.workspace.responses = ctx.workspace.responses.filter((row) => !mine(row));
  if (Array.isArray(ctx.workspace.drawEntries)) ctx.workspace.drawEntries = ctx.workspace.drawEntries.filter((row) => !mine(row));
  if (Array.isArray(ctx.workspace.questions)) ctx.workspace.questions = ctx.workspace.questions.filter((row) => !mine(row));
  if (Array.isArray(ctx.workspace.quizSets)) {
    ctx.workspace.quizSets = ctx.workspace.quizSets.map((set) => (set && Array.isArray(set.moduleIds)
      ? { ...set, moduleIds: set.moduleIds.filter((item) => item !== id) } : set));
  }
  liveRun.pruneLiveRun(ctx.workspace);
  pruneLiveStyle(ctx.workspace);
  const spotlight = currentSpotlight(ctx.workspace);
  if (spotlight && spotlight.kind === 'module' && spotlight.moduleId === id) delete ctx.workspace.attendeeSpotlight;
  const ended = [lowered.main || lowered.screens ? '화면에서 내림' : '', wasOpen || quizEnded ? '진행 종료' : ''].filter(Boolean);
  return {
    body: { removed: { id, type: module.type, ...removed }, lowered: { ...lowered, quizEnded } },
    auditDetail: `${String(module.title || name)} 삭제${ended.length ? ` (${ended.join('·')})` : ''}`,
  };
}

// ---- 참가자 휴대폰에 지금 보여 줄 것(owner 2026-12-22) ------------------------------------------
// 라이브 이벤트 현황의 실행 팝업에서 「참가자 휴대폰」을 고르면 참가자 화면이 그 이벤트를 바로 띄운다. 저장하는 것은 가리키는 값
// (종류·모듈 id·시각·개정 번호)뿐이고, 참가자에게 나가는 모양은 공개 읽기(server/public-events.js publicSpotlight)가 정한다:
// 공개한 모듈·진행 중인 퀴즈·운영 중인 룰렛·팀 투표처럼 참가자가 이미 볼 수 있는 것만. kind 'none'은 내린다(ifKind/ifModuleId/
// ifRouletteId를 주면 지금 가리키는 것이 그것일 때만 내려, 다른 운영자가 새로 띄운 것을 지우지 않는다).
const SPOTLIGHT_FEATURE = { quiz: 'quiz', roulette: 'draw', lucky: 'draw', vote: 'poll' };
const SPOTLIGHT_MODULE_TYPES = new Set(['poll', 'quiz', 'qa', 'draw', 'survey', 'photo', 'board']);
const SPOTLIGHT_NAMES = { quiz: '퀴즈', roulette: '모바일 룰렛', lucky: '럭키번호', vote: '팀 투표' };

function currentSpotlight(workspace) {
  const value = workspace && workspace.attendeeSpotlight;
  return value && typeof value === 'object' && !Array.isArray(value) && typeof value.kind === 'string' ? value : null;
}

function setSpotlight(ctx, input) {
  const kind = ctx.clean(input.kind, 16);
  const previous = currentSpotlight(ctx.workspace);
  if (kind === 'none') {
    const ifKind = ctx.clean(input.ifKind, 16);
    const ifModuleId = ctx.clean(input.ifModuleId, 120);
    // 룰렛은 여러 개라 빈 글자도 하나를 가리킨다(server/roulette-wheels.js): 보냈으면 언제나 견준다.
    const sameWheel = input.ifRouletteId === undefined || wheelIdOf(previous && previous.rouletteId) === ctx.clean(input.ifRouletteId, 120);
    const matches = Boolean(previous) && (!ifKind || previous.kind === ifKind) && (!ifModuleId || previous.moduleId === ifModuleId) && sameWheel;
    if (!matches) return { body: { spotlight: previous ? { ...previous } : null, cleared: false }, auditDetail: '참가자 휴대폰 · 내릴 것 없음' };
    delete ctx.workspace.attendeeSpotlight;
    return { body: { spotlight: null, cleared: true }, auditDetail: '참가자 휴대폰에서 내림' };
  }
  let spotlight;
  let name;
  if (kind === 'module') {
    const module = findModule(ctx, input.moduleId);
    if (!SPOTLIGHT_MODULE_TYPES.has(module.type)) throw ctx.fail(400, '참가자 휴대폰에 띄울 수 없는 종류입니다', 'moduleId');
    featureEnabled(ctx, module.type);
    if (module.published !== true || module.status === 'DRAFT') {
      throw ctx.fail(409, '참가자에게 공개한 이벤트만 휴대폰에 띄울 수 있습니다. 먼저 시작하세요', 'moduleId', 'SPOTLIGHT_NOT_PUBLIC');
    }
    spotlight = { kind, moduleId: module.id };
    name = String(module.title || MODULE_TYPE_NAMES[module.type] || '프로그램');
  } else if (Object.prototype.hasOwnProperty.call(SPOTLIGHT_FEATURE, kind)) {
    featureEnabled(ctx, SPOTLIGHT_FEATURE[kind]);
    spotlight = { kind };
    name = SPOTLIGHT_NAMES[kind];
    if (kind === 'roulette') {
      const wheelId = ctx.clean(input.rouletteId, 120);
      const wheel = wheelOf(ctx.workspace, wheelId);
      if (wheelId && !wheel) throw ctx.fail(404, '띄울 룰렛을 찾을 수 없습니다', 'rouletteId');
      if (wheel && wheel.id) spotlight.rouletteId = wheel.id;
      if (wheel && wheel.name) name = wheel.name;
    }
  } else {
    throw ctx.fail(400, '참가자 휴대폰에 띄울 것을 선택하세요', 'kind');
  }
  const revision = (previous && Number.isSafeInteger(previous.revision) ? previous.revision : 0) + 1;
  ctx.workspace.attendeeSpotlight = { ...spotlight, at: ctx.now, revision };
  return { body: { spotlight: { ...ctx.workspace.attendeeSpotlight } }, auditDetail: `${name} 참가자 휴대폰에 띄움` };
}

function reorderModules(ctx, input) {
  featureEnabled(ctx, 'quiz');
  const ids = Array.isArray(input.ids) ? input.ids.map((id) => ctx.clean(id, 120)) : [];
  const current = quizModules(ctx);
  if (ids.length !== current.length || new Set(ids).size !== ids.length || ids.some((id) => !current.some((item) => item.id === id))) {
    throw ctx.fail(409, '문항 목록이 바뀌었습니다. 새로 고친 뒤 순서를 다시 정하세요', 'ids', 'QUIZ_ORDER_CHANGED');
  }
  ids.forEach((id, index) => { current.find((item) => item.id === id).order = index + 1; });
  return { body: { ids } };
}

function saveQuizConfig(ctx, input) {
  featureEnabled(ctx, 'quiz');
  const color = (value, field) => {
    const text = ctx.clean(value, 16);
    if (text && !/^#[0-9a-fA-F]{6}$/.test(text)) throw ctx.fail(400, '색은 #rrggbb 형식으로 입력하세요', field);
    return text.toLowerCase();
  };
  const config = {
    menuTitle: ctx.clean(input.menuTitle, 20),
    textColor: color(input.textColor, 'textColor'),
    bgColor: color(input.bgColor, 'bgColor'),
  };
  ctx.workspace.quizConfig = config;
  // Low contrast is allowed but reported so the console can warn.
  const lowContrast = Boolean(config.textColor && config.bgColor && contrastRatio(config.textColor, config.bgColor) < 4.5);
  return { body: { quizConfig: config, lowContrast } };
}

const QUIZ_SET_MAX = 20;
const QUIZ_SET_TITLE_MAX = 40;
const QUIZ_SET_ITEMS_MAX = 50;

function quizSets(ctx) {
  return list(ctx.workspace.quizSets).filter((item) => item && typeof item === 'object' && typeof item.id === 'string');
}

function findQuizSet(ctx, id) {
  const wanted = ctx.clean(id, 120);
  const found = wanted ? quizSets(ctx).find((item) => item.id === wanted) : null;
  if (!found) throw ctx.fail(404, '퀴즈 묶음을 찾을 수 없습니다', 'id', 'QUIZ_SET_NOT_FOUND');
  return found;
}

function rejectRunningSet(ctx, set) {
  const live = quizLive(ctx);
  if (live && live.active === true && live.setId === set.id) {
    throw ctx.fail(409, '진행 중인 퀴즈 묶음은 바꿀 수 없습니다', 'id', 'QUIZ_SET_RUNNING');
  }
}

function saveQuizSet(ctx, input) {
  featureEnabled(ctx, 'quiz');
  const existing = input.id === undefined || input.id === null || input.id === '' ? null : findQuizSet(ctx, input.id);
  if (existing) rejectRunningSet(ctx, existing);
  const title = ctx.clean(input.title, QUIZ_SET_TITLE_MAX + 1);
  if (!title) throw ctx.fail(400, '묶음 이름을 입력하세요', 'title');
  if (title.length > QUIZ_SET_TITLE_MAX) throw ctx.fail(400, `묶음 이름은 ${QUIZ_SET_TITLE_MAX}자 이하로 입력하세요`, 'title');
  const ids = Array.isArray(input.moduleIds) ? input.moduleIds.map((id) => ctx.clean(id, 120)) : [];
  if (!ids.length || ids.length > QUIZ_SET_ITEMS_MAX) throw ctx.fail(400, `묶음에는 문항을 1~${QUIZ_SET_ITEMS_MAX}개 넣어 주세요`, 'moduleIds');
  if (new Set(ids).size !== ids.length) throw ctx.fail(400, '같은 문항을 두 번 넣을 수 없습니다', 'moduleIds');
  const known = new Set(quizModules(ctx).map((item) => item.id));
  if (ids.some((id) => !known.has(id))) throw ctx.fail(400, '퀴즈 문항만 묶을 수 있습니다', 'moduleIds');
  const all = quizSets(ctx);
  if (!existing && all.length >= QUIZ_SET_MAX) throw ctx.fail(409, `퀴즈 묶음은 ${QUIZ_SET_MAX}개까지 만들 수 있습니다`, 'title', 'QUIZ_SET_LIMIT');
  const set = { id: existing ? existing.id : ctx.makeId('qset'), title, moduleIds: ids };
  ctx.workspace.quizSets = existing ? all.map((item) => (item.id === set.id ? set : item)) : [...all, set];
  return { body: { quizSet: set } };
}

function deleteQuizSet(ctx, input) {
  featureEnabled(ctx, 'quiz');
  const set = findQuizSet(ctx, input.id);
  rejectRunningSet(ctx, set);
  ctx.workspace.quizSets = quizSets(ctx).filter((item) => item.id !== set.id);
  pruneLiveStyle(ctx.workspace);
  return { body: { deleted: set.id } };
}

function guardLiveRevision(ctx, input, live) {
  const current = live && Number.isSafeInteger(live.revision) ? live.revision : 0;
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
    throw ctx.fail(400, '확인한 퀴즈 진행 상태를 다시 불러오세요', 'expectedRevision');
  }
  if (input.expectedRevision !== current) {
    throw ctx.fail(409, '퀴즈 진행 상태가 바뀌었습니다. 최신 화면을 확인하세요', 'expectedRevision', 'QUIZ_LIVE_CHANGED');
  }
  return current;
}

function showQuizOnScreen(ctx, moduleId) {
  if (!list(ctx.event.features).includes('screen')) return;
  // The operator may keep the main event board out of the quiz (showOnMain === false): leave it exactly as it is.
  const run = quizLive(ctx);
  if (run && run.showOnMain === false) return;
  const previous = ctx.workspace.display;
  const hidden = previous && typeof previous === 'object' && previous.hidden === true;
  ctx.workspace.display = { type: 'quiz', moduleId, noticeId: null, at: ctx.now, ...(hidden ? { hidden: true } : {}) };
}

function liveBody(live) {
  return { quizLive: { active: live.active, moduleIds: [...live.moduleIds], index: live.index, phase: live.phase,
    updatedAt: live.updatedAt, revision: live.revision,
    ...(live.setId ? { setId: live.setId, setTitle: live.setTitle } : {}),
    ...(live.showOnMain === false ? { showOnMain: false } : {}) } };
}

// The questions a run draws from, in run order: a bundle's own order, or every quiz by `order`.
function quizPool(ctx, set) {
  const orderOf = (item) => (Number.isSafeInteger(item.order) ? item.order : 1e9);
  if (set) return list(set.moduleIds).map((id) => quizModules(ctx).find((item) => item.id === id)).filter(Boolean);
  return quizModules(ctx)
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (orderOf(a.item) - orderOf(b.item)) || a.index - b.index)
    .map(({ item }) => item);
}

// A question added after the run began joins the end of the queue at the next step (total grows). Questions
// already reached stay; the rest of the queue is rebuilt from the pool (unrevealed only). Queued, unopened
// questions still cannot be deleted during a run (deleteModules), so nothing queued ever disappears.
function refreshQuizQueue(ctx, live) {
  const reached = live.phase === 'INTRO' ? [] : live.moduleIds.slice(0, live.index + 1);
  const set = live.setId ? quizSets(ctx).find((item) => item.id === live.setId) : null;
  const pool = live.setId && !set ? live.moduleIds.map((id) => quizModules(ctx).find((item) => item.id === id)).filter(Boolean) : quizPool(ctx, set);
  const seen = new Set(reached);
  const rest = pool.filter((item) => item.revealed !== true && !seen.has(item.id)).map((item) => item.id);
  live.moduleIds = [...reached, ...rest];
}

// Which screens show the run: the main event board and/or chosen independent screens (their content becomes `quiz`).
// Same rule and key as screen.content.set ('programs'); ids must be live (not deleted, not revoked) screens of this event.
function parseQuizScreens(ctx, value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value) || (value.main !== undefined && typeof value.main !== 'boolean')) {
    throw ctx.fail(400, '보여 줄 화면을 확인하세요', 'screens');
  }
  const ids = value.screenIds === undefined ? [] : value.screenIds;
  if (!Array.isArray(ids) || ids.length > 50) throw ctx.fail(400, '보여 줄 화면을 확인하세요', 'screens');
  const wanted = [...new Set(ids.map((id) => ctx.clean(id, 120)).filter(Boolean))];
  const known = list(ctx.workspace.screens).filter((item) => item && typeof item === 'object' && !item.deletedAt && !item.revokedAt);
  if (wanted.length && !list(ctx.event.features).includes('screen')) throw ctx.fail(409, '이 행사에서는 쓰지 않는 기능입니다', 'screens');
  const screens = wanted.map((id) => {
    const found = known.find((item) => item.id === id);
    if (!found) throw ctx.fail(404, '스크린을 찾을 수 없거나 접근이 해제되었습니다', 'screens');
    return found;
  });
  return { main: value.main !== false, screens };
}

function startQuizLive(ctx, input) {
  featureEnabled(ctx, 'quiz');
  const existing = quizLive(ctx);
  const revision = guardLiveRevision(ctx, input, existing);
  if (existing && existing.active === true) throw ctx.fail(409, '이미 퀴즈가 진행 중입니다', undefined, 'QUIZ_LIVE_ACTIVE');
  if (quizModules(ctx).some((item) => item.status === 'OPEN')) {
    throw ctx.fail(409, '열려 있는 퀴즈를 먼저 마감하세요', undefined, 'QUIZ_LIVE_OPEN_EXISTS');
  }
  const target = parseQuizScreens(ctx, input.screens);
  const set = input.setId === undefined || input.setId === null || input.setId === '' ? null : findQuizSet(ctx, input.setId);
  const ordered = quizPool(ctx, set).filter((item) => item.revealed !== true);
  if (!ordered.length) throw ctx.fail(409, '진행할 퀴즈 문항이 없습니다', undefined, 'QUIZ_LIVE_EMPTY');
  const live = { active: true, moduleIds: ordered.map((item) => item.id), index: 0, phase: 'INTRO', updatedAt: ctx.now, revision: revision + 1,
    ...(set ? { setId: set.id, setTitle: set.title } : {}),
    ...(target ? { showOnMain: target.main } : {}) };
  ctx.workspace.quizLive = live;
  // 보여 줄 화면을 고른 시작이면, 고르지 않은 퀴즈 진행 스크린은 늘 나오던 화면으로 돌려놓는다.
  // 그대로 두면 이번 진행과 상관없이 퀴즈 장면을 계속 보이기 때문이다.
  if (target) {
    const chosen = new Set(target.screens.map((item) => item.id));
    for (const screen of list(ctx.workspace.screens)) {
      if (!screen || typeof screen !== 'object' || screen.deletedAt || screen.revokedAt || chosen.has(screen.id)) continue;
      if (!screen.content || screen.content.kind !== 'quiz') continue;
      returnToBase(screen, ctx.now);
    }
    // 대형 화면을 퀴즈에서 뺀 진행은 지난 퀴즈 출력이 남아 있으면 비운다(진행 중 퀴즈를 자동으로 고르기 때문).
    const shown = ctx.workspace.display;
    if (target.main === false && shown && shown.type === 'quiz') ctx.workspace.display = idleDisplay(shown);
  }
  for (const screen of target ? target.screens : []) putScreenContent(screen, { kind: 'quiz' }, ctx.now);
  showQuizOnScreen(ctx, null);
  return { body: liveBody(live) };
}

// 진행이 끝나면 이 진행이 차지한 화면을 돌려준다: 대형 화면(quiz 표시)은 idle로(가림은 유지),
// 퀴즈를 보이던 TV는 그 전에 늘 나오던 화면으로(screen.content.set처럼 revision을 올린다). 참가자 휴대폰의 퀴즈 알림도 이 진행의 것이라 함께 내린다
// (남기면 휴대폰을 고르지 않고 시작한 다음 퀴즈가 휴대폰에 뜬다).
function releaseQuizScreens(ctx, live) {
  const spotlight = currentSpotlight(ctx.workspace);
  if (spotlight && spotlight.kind === 'quiz') delete ctx.workspace.attendeeSpotlight;
  const shown = ctx.workspace.display;
  if (live.showOnMain !== false && shown && shown.type === 'quiz') ctx.workspace.display = idleDisplay(shown);
  for (const screen of list(ctx.workspace.screens)) {
    if (!screen || typeof screen !== 'object' || screen.deletedAt || screen.revokedAt) continue;
    if (screen.content && screen.content.kind === 'quiz') returnToBase(screen, ctx.now);
  }
}

function nextQuizLive(ctx, input) {
  featureEnabled(ctx, 'quiz');
  const live = quizLive(ctx);
  guardLiveRevision(ctx, input, live);
  if (!live || live.active !== true) throw ctx.fail(409, '진행 중인 퀴즈가 없습니다', undefined, 'QUIZ_LIVE_INACTIVE');
  const at = (index) => findModule(ctx, live.moduleIds[index]);
  const open = (index) => {
    const module = at(index);
    if (module.revealed === true) throw ctx.fail(409, '이미 정답을 공개한 문항입니다', undefined, 'QUIZ_REVEALED');
    module.status = 'OPEN';
    module.published = true;
    live.index = index;
    live.phase = 'QUESTION';
    showQuizOnScreen(ctx, module.id);
  };
  if (live.phase === 'INTRO') {
    refreshQuizQueue(ctx, live);
    if (!live.moduleIds.length) { live.phase = 'END'; live.active = false; } else open(0);
  }
  else if (live.phase === 'QUESTION' || live.phase === 'CLOSED') {
    // One press closes answer intake and shows the answer (like a slide). CLOSED only exists for runs begun before this flow.
    const module = at(live.index);
    module.status = 'CLOSED';
    module.revealed = true;
    live.phase = 'REVEAL';
    showQuizOnScreen(ctx, module.id);
  } else if (live.phase === 'REVEAL') {
    refreshQuizQueue(ctx, live);
    if (live.index + 1 < live.moduleIds.length) open(live.index + 1);
    else {
      live.phase = 'END';
      live.active = false;
      // 대형 화면을 이 진행이 차지했다면 끝나면서 돌려준다(다음 진행이 이전 문항을 잡지 않게).
      releaseQuizScreens(ctx, live);
    }
  } else throw ctx.fail(409, '진행 중인 퀴즈가 없습니다', undefined, 'QUIZ_LIVE_INACTIVE');
  live.updatedAt = ctx.now;
  live.revision += 1;
  return { body: liveBody(live) };
}

// Ending is always allowed, even if the quiz feature was switched off meanwhile: a stuck live quiz must be closable.
function endQuizLive(ctx, input) {
  const live = quizLive(ctx);
  guardLiveRevision(ctx, input, live);
  if (!live || live.active !== true) throw ctx.fail(409, '진행 중인 퀴즈가 없습니다', undefined, 'QUIZ_LIVE_INACTIVE');
  for (const id of live.moduleIds) {
    const module = list(ctx.workspace.modules).find((item) => item && item.id === id);
    if (module && module.status === 'OPEN') module.status = 'CLOSED';
  }
  const display = ctx.workspace.display;
  void display;
  releaseQuizScreens(ctx, live);
  live.active = false;
  live.phase = 'END';
  live.updatedAt = ctx.now;
  live.revision += 1;
  return { body: liveBody(live) };
}

async function apply(ctx) {
  switch (ctx.command) {
    case 'module.save': return saveModule(ctx, ctx.input);
    case 'quiz.bulk.save': return saveQuizBulk(ctx, ctx.input);
    case 'quiz.edit.save': return saveQuizEdit(ctx, ctx.input);
    case 'module.status': return updateModuleStatus(ctx, ctx.input);
    case 'module.reveal': return revealQuiz(ctx, ctx.input);
    case 'module.delete': return deleteModules(ctx, ctx.input);
    case 'module.remove': return removeModule(ctx, ctx.input);
    case 'module.reorder': return reorderModules(ctx, ctx.input);
    case 'scene.save': return saveScene(ctx, ctx.input);
    case 'scene.delete': return deleteScene(ctx, ctx.input);
    case 'scene.reorder': return reorderScenes(ctx, ctx.input);
    case 'quiz.config.save': return saveQuizConfig(ctx, ctx.input);
    case 'quiz.set.save': return saveQuizSet(ctx, ctx.input);
    case 'quiz.set.delete': return deleteQuizSet(ctx, ctx.input);
    case 'quiz.live.start': return startQuizLive(ctx, ctx.input);
    case 'quiz.live.next': return nextQuizLive(ctx, ctx.input);
    case 'quiz.live.end': return endQuizLive(ctx, ctx.input);
    case 'response.submit': return submitResponse(ctx, ctx.input);
    case 'response.grade': return gradeResponse(ctx, ctx.input);
    case 'question.submit': return submitQuestion(ctx, ctx.input);
    case 'question.edit': return editQuestion(ctx, ctx.input);
    case 'question.edit.approve': return approveQuestionEdit(ctx, ctx.input);
    case 'question.edit.reject': return rejectQuestionEdit(ctx, ctx.input);
    case 'question.manage': return manageQuestion(ctx, ctx.input);
    case 'question.like': return toggleQuestionLike(ctx, ctx.input);
    case 'photo.submit': return submitPhoto(ctx, ctx.input);
    case 'photo.moderate': return moderatePhoto(ctx, ctx.input);
    case 'post.submit': return submitPost(ctx, ctx.input);
    case 'post.moderate': return moderatePost(ctx, ctx.input);
    case 'draw.enter': return enterDraw(ctx, ctx.input);
    case 'draw.run': return draw(ctx, ctx.input);
    case 'draw.publish': return publishDraw(ctx, ctx.input);
    case 'display.set': return setDisplay(ctx, ctx.input);
    case 'attendee.spotlight.set': return setSpotlight(ctx, ctx.input);
    default: throw ctx.fail(400, '지원하지 않는 프로그램 작업입니다', 'command');
  }
}

module.exports = { COMMANDS, apply, lowerFromScreens, currentSpotlight, resolveDisplayTarget, normalizeDisplaySnapshot, sameDisplaySnapshot, guardExpectedDisplay, rejectForgedDisplayCombo };
