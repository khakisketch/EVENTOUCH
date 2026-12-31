'use strict';

const crypto = require('node:crypto');
const { cookieToken } = require('./attendees');
const { normalizeHomeStyle } = require('./attendee-home-style');
const { normalizeHomeMenus } = require('./attendee-home-menus');
const { luckyDigits } = require('./lucky-numbers');
const luckyReveal = require('./lucky-reveal');
const liveStyleRules = require('./live-style');
const { publicDrawSpin } = require('./draw-spin');
const { rouletteSchedule } = require('./roulette-schedule');
const { WHEEL_TURN_MS, wheelsOf, wheelOf, wheelResults, stageResults } = require('./roulette-wheels');
const { quizAnswers, manualOrAuto } = require('./quiz-answer');
const sceneRules = require('./screen-scenes');
const { enteredTagline } = require('./page-intro');
const { ownQuizScore, quizRanking } = require('./quiz-score');
const { noticeIdsOf } = require('./notice-display');
const { tierParts } = require('./prize-tiers');
const { ROW_MARK, sharedRowsOf } = require('./shared-row');
const { WITHOUT_LOG } = require('./workspace-columns');

const PUBLIC_STAGES = new Set(['READY', 'LIVE', 'ENDED']);
const TICKET_TOKEN = /^(?:[A-Za-z0-9_-]{32,128}|ET:[A-Za-z0-9_-]{1,80}:T-[A-Za-z0-9_-]{32,128})$/;

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function copy(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function text(value, max = 5000) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

// Same count and rule as participant signup (server/commands/participants.js
// eventCapacity + isActive): an event with a capacity is full once its active
// (not cancelled) participants, waiting list included, reach that capacity.
// Kept here as a boolean only: the headcount itself never leaves the server.
function isActiveParticipant(person) {
  return Boolean(person) && person.status !== 'CANCELLED' && person.cancelled !== true;
}

function signupFull(source, event) {
  const capacity = Number(object(event).capacity);
  if (!Number.isFinite(capacity) || capacity <= 0) return false;
  return array(source.participants).filter(isActiveParticipant).length >= capacity;
}

function pick(source, keys) {
  const result = {};
  for (const key of keys) {
    if (Object.hasOwn(source, key) && source[key] !== undefined) result[key] = copy(source[key]);
  }
  return result;
}

function publicImage(value) {
  const source = object(value);
  const fileId = text(source.fileId, 160);
  const contentType = text(source.type, 80);
  const size = Number(source.size);
  if (/^[A-Za-z0-9_-]{1,160}$/.test(fileId) &&
      ['image/png', 'image/jpeg', 'image/webp'].includes(contentType) &&
      Number.isSafeInteger(size) && size >= 0 && size <= 600000) {
    return {
      fileId,
      name: text(source.name, 200),
      type: contentType,
      size,
    };
  }
  const data = text(source.data, 900000);
  if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) return null;
  const width = Number(source.width);
  const height = Number(source.height);
  return {
    data,
    width: Number.isFinite(width) && width > 0 && width <= 10000 ? width : 1,
    height: Number.isFinite(height) && height > 0 && height <= 10000 ? height : 1,
  };
}

function publicAttachment(value) {
  const source = object(value);
  const fileId = text(source.fileId, 160);
  const contentType = text(source.type, 80);
  const size = Number(source.size);
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(fileId) || contentType !== 'application/pdf' ||
      !Number.isSafeInteger(size) || size < 0 || size > 600000) return null;
  return {
    fileId,
    name: text(source.name, 200),
    type: contentType,
    size,
  };
}

// 일정 이미지: 파일 id와 설명만 공개한다(이름·크기·형식 같은 저장 정보는 내보내지 않는다).
function publicProgramImage(value) {
  const source = object(value);
  const fileId = text(source.fileId, 160);
  const alt = text(source.alt, 240);
  return /^[A-Za-z0-9_-]{1,160}$/.test(fileId) && alt.trim() ? { fileId, alt } : null;
}

function publicValue(value, depth = 0) {
  if (depth > 4) return null;
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return value.slice(0, 4000);
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => publicValue(item, depth + 1));
  if (!value || typeof value !== 'object') return null;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !['__proto__', 'constructor', 'prototype'].includes(key))
      .slice(0, 100)
      .map(([key, item]) => [key, publicValue(item, depth + 1)])
  );
}

function publicEvent(row) {
  const source = object(row.payload);
  const stage = text(source.stage, 24).toUpperCase();
  if (!PUBLIC_STAGES.has(stage)) return null;
  const capacity = Number(source.capacity);
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: text(source.name, 160),
    date: text(source.date, 32),
    start: text(source.start, 16),
    end: text(source.end, 16),
    capacity: Number.isFinite(capacity) && capacity >= 0 ? capacity : 0,
    stage,
    features: [...new Set(array(source.features).filter((item) => typeof item === 'string').slice(0, 40))],
  };
}

function publicField(field) {
  const source = object(field);
  return {
    id: text(source.id, 100),
    label: text(source.label, 160),
    type: text(source.type, 24),
    required: source.required === true,
    options: array(source.options).filter((option) => typeof option === 'string').map((option) => option.slice(0, 200)),
  };
}

// 운영자가 직접 쓴 안내 가운데 표시를 끈 것은 휴대폰에 보이지 않을 뿐 아니라 응답에도 싣지 않는다: 적어 둔 메모일 수 있다.
function publicHomeBlocks(blocks) {
  const off = new Set(blocks.hidden.filter((key) => key.startsWith('custom:')));
  const shown = (keys) => keys.filter((key) => !off.has(key));
  return { ...blocks, order: shown(blocks.order), hidden: shown(blocks.hidden), custom: blocks.custom.filter((item) => !off.has(`custom:${item.id}`)) };
}

function publicPage(source, publicModuleIds = new Set()) {
  const branding = object(source.branding);
  const page = object(object(source.pageExperience).published);
  const menus = normalizeHomeMenus(page.homeMenus);
  const accent = /^#[0-9a-f]{6}$/i.test(page.accent) ? page.accent.toUpperCase() : '#E76D26';
  const published = {
    accent,
    // Nothing entered: the page shows no 행사 소개 at all.
    intro: text(typeof page.intro === 'string' ? page.intro : enteredTagline(branding), 160),
    showAnnouncements: page.showAnnouncements !== false,
    showSchedule: page.showSchedule !== false,
    showVenue: page.showVenue !== false,
    showPrograms: page.showPrograms !== false,
    logo: publicImage(Object.hasOwn(page, 'logo') ? page.logo : branding.logo),
    keyvisual: publicImage(Object.hasOwn(page, 'keyvisual') ? page.keyvisual : branding.keyvisual),
    // Optional and additive: old workspaces and older clients retain the
    // historical default; no published image or homeStyle is rewritten.
    ...(source.defaultHomeBanner === 'neutral' ? { defaultHomeBanner: 'neutral' } : {}),
    // Published-only design: the draft, version counters, and any internal
    // control state never project. Malformed stored JSON degrades to the
    // default safe allowlist instead of failing the read.
    homeStyle: normalizeHomeStyle(page.homeStyle),
    homeMenus: { ...menus, programs: menus.programs.filter(id => publicModuleIds.has(id)), blocks: publicHomeBlocks(menus.blocks) },
  };
  return {
    pageExperience: { published },
    branding: { tagline: published.intro, logo: published.logo, keyvisual: published.keyvisual },
  };
}

function publicDrawStyle(value) {
  const source = object(value);
  const color = (input) => (typeof input === 'string' && /^#[0-9a-fA-F]{6}$/.test(input) ? input.toLowerCase() : '');
  const textColor = color(source.textColor);
  const bgColor = color(source.bgColor);
  const bgImage = publicImage(source.bgImage);
  return textColor || bgColor || bgImage ? { textColor, bgColor, bgImage } : null;
}

// 칸으로 공개하는 중인 결과의 id 집합. 이 결과의 이름·번호·"당첨"은 모두 끝까지 공개되기 전에는 나가지 않는다.
function pendingRevealOutcomes(workspace) {
  const ids = new Set();
  for (const module of array(workspace.modules)) {
    for (const entry of array(object(module).drawHistory)) {
      const row = object(entry);
      if (row.reveal && !luckyReveal.revealComplete(row.reveal) && typeof row.id === 'string') ids.add(row.id);
    }
  }
  return ids;
}

// 라이브 화면 꾸미기의 공개 모양: 허용한 값과 공개 파일만. 빈 칸은 빼고, 아무것도 없으면 null.
function publicLiveStyle(value, shown) {
  const stored = liveStyleRules.storedLiveStyle(value);
  const pick = (style) => {
    const out = {};
    for (const key of ['title', 'guide', 'button', 'textColor', 'bgColor', 'accentColor', 'cellShape', 'wheelColors']) if (style[key]) out[key] = style[key];
    for (const key of ['logo', 'bgImage']) {
      const image = style[key] && publicImage(style[key]);
      if (image && image.fileId) out[key] = image;
    }
    return out;
  };
  const base = pick(stored.default);
  const programs = {};
  for (const [id, style] of Object.entries(stored.programs)) {
    if (!shown.has(id)) continue;
    const kept = pick(style);
    if (Object.keys(kept).length) programs[id] = kept;
  }
  if (!Object.keys(base).length && !Object.keys(programs).length) return null;
  return { default: base, programs };
}

function publicWinner(winner, nowMs = Date.now(), withheld = false) {
  const source = object(winner);
  if (withheld) {
    // 공개 전: 종류와 등급만. 이름·소속·번호는 나가지 않고, 칸은 결과(reveal)로만 공개된다.
    const pending = { name: '', company: '', revealPending: true };
    if (source.kind === 'PERSON' || source.kind === 'COMPANY') pending.kind = source.kind;
    if (typeof source.tier === 'string' && source.tier) pending.tier = source.tier.slice(0, 80);
    return pending;
  }
  // The number is called first; the identity follows once the server clock
  // passes identityRevealAt, so a poll can never show the name early.
  const revealAt = Date.parse(source.identityRevealAt);
  const hidden = Number.isFinite(revealAt) && nowMs < revealAt;
  const projected = hidden ? {
    name: '',
    company: '',
    identityHidden: true,
    identityRevealAt: text(source.identityRevealAt, 64),
  } : {
    name: text(source.name, 120),
    company: text(source.company, 160),
  };
  if (source.kind === 'PERSON' || source.kind === 'COMPANY') projected.kind = source.kind;
  if (typeof source.tier === 'string' && source.tier) projected.tier = source.tier.slice(0, 80);
  if (Number.isInteger(source.luckyNumber)) projected.luckyNumber = source.luckyNumber;
  return projected;
}

function drawRewardHidden(workspace, reward, nowMs, pending = pendingRevealOutcomes(workspace)) {
  const origin = object(reward && reward.source);
  if (origin.kind !== 'draw') return false;
  const program = array(workspace.drawPrograms).find((item) => item && item.id === origin.programId);
  const winner = program && array(program.winners)[origin.winnerIndex];
  if (winner && typeof winner.outcomeId === 'string' && pending.has(winner.outcomeId)) return true;
  const revealAt = winner ? Date.parse(winner.identityRevealAt) : NaN;
  return Number.isFinite(revealAt) && nowMs < revealAt;
}

// 본인이 뽑힌 추첨 경품을 휴대폰의 축하 창에 나누어 적을 말: 어느 추첨, 몇 등, 무슨 상품, 언제 이 사람 것이 되었는지(업체 추첨은 운영자가
// 받을 사람을 정한 때). 이름이 공개되어 본인에게 이미 보이는 경품에만 붙고, 추첨 이름은 참가자에게 공개한 추첨의 것만 나간다.
function drawWin(workspace, reward) {
  const origin = object(reward.source);
  if (origin.kind !== 'draw') return {};
  const program = object(array(workspace.drawPrograms).find((item) => item && item.id === origin.programId));
  const { place, prize } = tierParts(program.prizeTiers, text(origin.tier, 80));
  return { draw: {
    name: program.published === true ? text(program.name, 80) : '', place: text(place, 80), prize: text(prize, 80),
    at: text(reward.assignedAt, 64) || text(reward.at, 64),
  } };
}

// Live quiz progress for phones and the venue board: phase, position and the
// current question id only. The snapshot order and every answer stay private.
function publicQuizLive(source) {
  const live = object(source.quizLive);
  const config = object(source.quizConfig);
  const hex = (value) => (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : '');
  const ids = array(live.moduleIds);
  const phases = ['INTRO', 'QUESTION', 'CLOSED', 'REVEAL', 'END'];
  return {
    quizConfig: { menuTitle: text(config.menuTitle, 20), textColor: hex(config.textColor), bgColor: hex(config.bgColor) },
    quizLive: live.active === true && phases.includes(live.phase) ? {
      active: true,
      phase: live.phase,
      index: Number.isSafeInteger(live.index) ? live.index : 0,
      total: ids.length,
      // Ids only (the board can step back to earlier scenes); texts and answers are never here.
      // Only what has been reached: nothing about upcoming (still hidden) questions.
      moduleIds: live.phase === 'INTRO' ? [] : ids.slice(0, (Number.isSafeInteger(live.index) ? live.index : 0) + 1)
        .filter((id) => typeof id === 'string').map((id) => text(id, 120)),
      moduleId: ['QUESTION', 'CLOSED', 'REVEAL'].includes(live.phase) ? text(ids[live.index], 120) : null,
      revision: Number.isSafeInteger(live.revision) ? live.revision : 0,
      // The quiz's own id and name only ("입장 퀴즈"); never the member list.
      ...(typeof live.setId === 'string' && live.setId ? { setId: text(live.setId, 120) } : {}),
      ...(typeof live.setTitle === 'string' && live.setTitle ? { setTitle: text(live.setTitle, 40) } : {}),
    } : null,
  };
}

// Which quiz a question belongs to, so a phone lists a quiz once and not one line per question. It is read only for questions
// already shown (publicModule); a question kept in two quizzes belongs to the one being run, else to the first.
function quizByQuestion(source) {
  const live = object(source.quizLive);
  const running = live.active === true ? live.setId : null;
  const quizzes = new Map();
  for (const set of array(source.quizSets)) {
    if (!set || typeof set.id !== 'string' || !text(set.title, 40)) continue;
    for (const id of array(set.moduleIds)) if (!quizzes.has(id) || set.id === running) quizzes.set(id, { id: text(set.id, 120), title: text(set.title, 40) });
  }
  return quizzes;
}

/** 지금 행사 대형 화면과 TV들이 띄우고 있는 것. */
function shownDisplays(source) {
  const contents = array(source.screens).filter((screen) => screen && !screen.deletedAt && !screen.revokedAt).map((screen) => object(screen.content));
  return [object(source.display), ...contents.filter((content) => content.kind === 'program').map((content) => object(content.display))];
}

/** 꾸미기를 내보낼 퀴즈와 팀 투표의 이름표(server/live-style.js): 진행했거나 참가자에게 이미 보이는 것, 지금 화면에 띄운 것만. */
function publicGroupTargets(source, modules, quizzes, voteConfig, teams) {
  const shown = shownDisplays(source);
  const live = object(source.quizLive);
  const asked = modules.filter((module) => module.type === 'quiz');
  const sets = new Set([live.setId, ...asked.map((module) => object(quizzes.get(module.id)).id),
    ...shown.filter((display) => display.type === 'quizrank').map((display) => display.setId)].filter(Boolean));
  const vote = teams.length > 0 && (!voteConfig || voteConfig.status === 'OPEN' || voteConfig.resultsPublished ||
    array(source.votes).length > 0 || shown.some((display) => display.type === 'vote'));
  return [...[...sets].map((id) => `quizSet:${id}`), ...(asked.length || live.active === true ? ['quizAll'] : []), ...(vote ? ['teamVote'] : [])];
}

function publicModule(module, responses, attendeeId = null, nowMs = Date.now(), quizSet = null) {
  const source = object(module);
  const projected = {
    id: text(source.id, 120),
    type: text(source.type, 32),
    title: text(source.title, 300),
    status: text(source.status, 24),
    published: true,
    // A number, not a hash of the definition: an unrevealed quiz answer
    // must not become guessable from the public projection.
    contentVersion: Number.isSafeInteger(source.contentVersion) && source.contentVersion >= 0 ? source.contentVersion : 0,
  };
  if (Array.isArray(source.options)) projected.options = source.options.filter((option) => typeof option === 'string').map((option) => option.slice(0, 200));
  if (Array.isArray(source.questions)) projected.questions = source.questions.filter((question) => typeof question === 'string').map((question) => question.slice(0, 300));
  if (source.type === 'poll') {
    if (source.pollStyle === 'ranking') projected.pollStyle = 'ranking';
    // Aggregate only: the poll board needs counts, never who voted. Responses
    // themselves stay out of the public projection.
    const answers = array(responses).filter((response) => response && response.moduleId === source.id);
    // A poll set to reveal after close shows only how many voted until then:
    // no per-option tally reaches phones or the venue board while it is open.
    if (source.resultsAfterClose === true && source.status !== 'CLOSED') {
      projected.resultsHidden = true;
      projected.count = answers.length;
    } else {
      projected.counts = array(projected.options).map((option) =>
        answers.filter((response) => response.answer === option).length
      );
    }
  }
  if (source.type === 'quiz') {
    if (quizSet) projected.quizSet = quizSet;
    projected.revealed = source.revealed === true;
    // 객관식: 보기(options)는 처음부터 공개이고, 정답은 아래처럼 공개한 뒤에만 싣는다. 보기별 응답 수도 공개한 뒤에만.
    if (source.quizKind === 'choice') projected.quizKind = 'choice';
    if (projected.revealed) {
      projected.answer = text(source.answer, 1000);
      projected.answers = quizAnswers(source).map((item) => text(item, 200));
      if (source.quizKind === 'choice') {
        const given = array(responses).filter((response) => response && response.moduleId === source.id);
        projected.counts = array(projected.options).map((option) => given.filter((response) => response.answer === option).length);
      }
    }
    // Aggregate only, like the poll board: the venue screen's problem scene
    // shows how many responses arrived, never who. The answer stays private
    // until revealed (pinned by server-domain tests).
    projected.count = array(responses).filter((response) => response && response.moduleId === source.id).length;
  }
  if (source.type === 'draw') {
    // 응모 방식 여부만 공개한다. 누가 응모했는지는 본인 것만 workspace.enteredModuleIds로 나간다.
    if (source.entryMode === 'ENTRY') projected.entryMode = 'ENTRY';
    projected.drawHistory = array(source.drawHistory).filter((result) => result && result.published === true).map((result) => ({
      id: text(result.id, 120),
      at: text(result.at, 64),
      published: true,
      ...(result.programName ? { programName: text(result.programName, 80) } : {}),
      // Which draw program the result belongs to (its id is already public in drawPrograms), and whether it ended a
      // stage spin: every screen lands a spun result at the same server moment (server/draw-spin.js).
      ...(typeof result.programId === 'string' && result.programId ? { programId: text(result.programId, 120) } : {}),
      ...(result.spun === true ? { spun: true } : {}),
      // 칸으로 공개하는 결과: 공개한 칸만(나머지 null)과 칸 수. 칸 값 전체는 나가지 않는다.
      ...(luckyReveal.publicReveal(result.reveal) ? { reveal: luckyReveal.publicReveal(result.reveal) } : {}),
      // Stage reference keeps name/company for compatibility plus the safe
      // display metadata (kind/tier/drawn lucky number). Internal winner
      // links, tickets, and contact details never project. Cancelled winners
      // (현장에 없음) never project either: the stage and the phones show
      // who can still collect, while the console keeps the struck row. The
      // requesting attendee's own rows carry mine so their phone can greet
      // them; names alone never identify anyone (namesakes stay ambiguous
      // on purpose).
      winners: array(result.winners)
        .filter((winner) => winner && !winner.cancelled && (typeof winner.name === 'string' || typeof winner.company === 'string'))
        .map((winner) => {
          const projected = publicWinner(winner, nowMs, !luckyReveal.revealComplete(result.reveal));
          if (attendeeId && winner && typeof winner.id === 'string' && winner.id && winner.id === attendeeId && projected.identityHidden !== true && projected.revealPending !== true) {
            // Before the identity is revealed the phone does not greet the winner either.
            projected.mine = true;
          }
          return projected;
        }),
    }));
  }
  return projected;
}

function ownTicketBalance(source, attendeeId) {
  const initial = Number(source.ticketInitial);
  let balance = Number.isInteger(initial) && initial >= 0 && initial <= 999 ? initial : 0;
  for (const visit of array(source.visits)) {
    if (!visit || visit.corrected === true || visit.participantId !== attendeeId) continue;
    const delta = Number(visit.delta);
    if (Number.isInteger(delta)) balance += delta;
  }
  return balance;
}

function stampGoalProjection(value) {
  const goal = object(value);
  const count = Number(goal.count);
  const prize = text(goal.prize, 80);
  if (goal.enabled === false) return null;
  return Number.isSafeInteger(count) && count >= 1 && count <= 100 && prize ? { count, prize } : null;
}

function publicQuestion(question, own = false, attendeeId = null) {
  const source = object(question);
  const likedCount = array(source.likes).length;
  return {
    id: text(source.id, 120),
    moduleId: text(source.moduleId, 120),
    name: text(source.name, 120),
    text: text(source.text, 1000),
    answer: text(source.answer, 2000),
    approved: source.approved === true,
    // Preserve the bounded legacy projection for old clients while exposing
    // the exact aggregate without any reaction-owner identifiers.
    likes: Array.from({ length: Math.min(1000, likedCount) }, () => true),
    likedCount,
    // A verified participant may see only their own reaction. Never expose
    // the stored identifiers, and do not personalize the anonymous response.
    ...(attendeeId ? { likedByMe: array(source.likes).includes(attendeeId) } : {}),
    ...(own ? {
      own: true,
      pendingEdit: source.pendingEdit ? { id: text(source.pendingEdit.id, 120), text: text(source.pendingEdit.text, 500) } : null,
      // Older servers do not clear this new field on later edits. Never show
      // a stale decision beside a newer proposal or a changed public question.
      editRejection: source.approved === true && !source.pendingEdit && source.editRejection && source.editRejection.baseText === source.text ? {
        id: text(source.editRejection.id, 120), text: text(source.editRejection.text, 500),
        reason: text(source.editRejection.reason, 300),
      } : null,
    } : {}),
  };
}

function publicPhoto(photo, own = false) {
  const source = object(photo);
  const image = publicImage(source.image);
  if (!image) return null;
  return {
    id: text(source.id, 120),
    name: text(source.name, 120),
    image,
    caption: text(source.caption, 1000),
    status: source.status === 'APPROVED' ? 'APPROVED' : text(source.status, 24),
    at: text(source.at, 64),
    ...(own && source.participantId ? { participantId: text(source.participantId, 160) } : {}),
  };
}

function publicPost(post, own = false) {
  const source = object(post);
  return {
    id: text(source.id, 120),
    name: text(source.name, 120),
    body: text(source.body, 2000),
    status: text(source.status, 24),
    at: text(source.at, 64),
    ...(own && source.participantId ? { participantId: text(source.participantId, 160) } : {}),
  };
}

// 대형 화면에 올린 장면 한 개의 공개 모양. 올리지 않은 장면은 어디에도 싣지 않는다.
function publicScene(scene) {
  const source = sceneRules.storedScene(scene);
  if (!source) return null;
  const image = publicImage(source.image);
  return {
    id: source.id,
    template: source.template,
    title: source.title,
    body: source.body,
    background: source.background,
    ...(image && image.fileId ? { image } : {}),
    show: source.show,
    // 요소로 그리는 장면: 사진 요소는 공개해도 되는 이미지 정보만 싣는다(없거나 맞지 않으면 빈 사진 칸).
    elements: source.elements.map((element) => {
      if (element.kind !== 'image') return element;
      const photo = publicImage(element.imageRef);
      return { ...element, imageRef: photo && photo.fileId ? photo : null };
    }),
  };
}

function shownScenes(source, display) {
  const shown = object(display);
  if (shown.type !== 'scene' || typeof shown.sceneId !== 'string') return [];
  const found = array(source.screenScenes).map((item) => publicScene(item)).find((item) => item && item.id === shown.sceneId);
  return found ? [found] : [];
}

// 연결한 TV에만 띄운 장면. 행사 공개 정보에는 싣지 않는다(대형 화면의 선택과 다르다). TV가 그 그림을 받아도 되는지에만 쓴다(files.js).
function tvScenes(source) {
  return array(source.screens)
    .filter((screen) => screen && !screen.deletedAt && !screen.revokedAt && object(screen.content).kind === 'program')
    .flatMap((screen) => shownScenes(source, screen.content.display));
}

function publicDisplay(value, modules, scenes = [], workspace = null) {
  // The venue screen is public by nature, so the operator's selection is
  // public too — but only the selection. Internal fields never cross over.
  const source = object(value);
  const type = ['notice', 'poll', 'draw', 'quiz', 'qa', 'survey', 'roulette', 'vote', 'photo', 'scene', 'quizrank'].includes(source.type)
    ? source.type
    : 'idle';
  const mask = source.hidden === true ? { hidden: true } : {};
  if (type === 'idle') return { type: 'idle', moduleId: null, ...mask };
  if (type === 'roulette') {
    // 룰렛이 여러 개면 어느 것인지와 그 이름을 함께 싣는다. 이름은 연 룰렛이라 이미 참가자에게 보인다.
    const wheel = wheelOf(workspace, source.rouletteId);
    return { type, moduleId: null, noticeId: null, ...(wheel && wheel.id ? { rouletteId: text(wheel.id, 120) } : {}), ...(wheel && wheel.name ? { name: text(wheel.name, 80) } : {}), ...mask };
  }
  if (type === 'vote') return { type, moduleId: null, noticeId: null, ...mask };
  if (type === 'quizrank') return { type, moduleId: null, noticeId: null, ...(text(source.setId, 120) ? { setId: text(source.setId, 120) } : {}), ...mask };
  if (type === 'scene') {
    const sceneId = text(source.sceneId, 120);
    return scenes.some((scene) => scene.id === sceneId) ? { type, moduleId: null, noticeId: null, sceneId, ...mask } : { type: 'idle', moduleId: null, ...mask };
  }
  const moduleId = typeof source.moduleId === 'string' ? source.moduleId.slice(0, 120) : null;
  const drawId = type === 'draw' ? text(source.drawId, 120) : '';
  if (type === 'draw' && !drawId && source.ready === true && modules.some((module) => module.id === moduleId && module.type === 'draw')) {
    return { type, moduleId, noticeId: null, ready: true, programId: text(source.programId, 120), ...mask };
  }
  if (drawId && !modules.some((module) => module.id === moduleId && module.type === 'draw' &&
      module.drawHistory.some((result) => result.id === drawId))) {
    return { type: 'idle', moduleId: null, ...mask };
  }
  const noticeIds = noticeIdsOf(source).map((id) => id.slice(0, 120));
  return {
    type,
    moduleId,
    noticeId: typeof source.noticeId === 'string' ? source.noticeId.slice(0, 120) : null,
    ...(noticeIds.length > 1 ? { noticeIds } : {}),
    ...(drawId ? { drawId } : {}),
    // The board renders the mask; the mask carries no private fields.
    ...mask,
  };
}

// 참가자 휴대폰에 지금 띄운 것(owner 2026-12-22, 저장 규칙: server/commands/engagement.js setSpotlight).
// 가리키는 것이 지금 참가자에게 공개된 것일 때만 나간다: 공개 모듈 목록에 있는 모듈(종류·이름·상태), 진행 중인 퀴즈(묶음 이름),
// 운영 중인 룰렛, 받는 중이거나 결과를 공개한 팀 투표, 럭키번호(범위를 정했을 때). 그 밖이면 null이라 내린 뒤에는 보이지 않는다.
function publicSpotlight(source, modules, allowedFeatures, voteConfig, teams) {
  const value = object(source.attendeeSpotlight);
  const at = text(value.at, 64);
  const revision = Number.isSafeInteger(value.revision) ? value.revision : 0;
  if (value.kind === 'module') {
    const module = modules.find((item) => item.id === text(value.moduleId, 120));
    return module ? { kind: 'module', moduleId: module.id, type: module.type, title: module.title, status: module.status, at, revision } : null;
  }
  if (value.kind === 'quiz') {
    const live = object(source.quizLive);
    if (!allowedFeatures.has('quiz') || live.active !== true) return null;
    return { kind: 'quiz', title: typeof live.setTitle === 'string' ? text(live.setTitle, 40) : '', at, revision };
  }
  if (value.kind === 'roulette') {
    const wheel = wheelOf(source, value.rouletteId);
    return allowedFeatures.has('draw') && wheel && wheel.config.status === 'OPEN'
      ? { kind: 'roulette', at, revision, ...(wheel.id ? { rouletteId: text(wheel.id, 120) } : {}), ...(wheel.name ? { title: text(wheel.name, 80) } : {}) } : null;
  }
  if (value.kind === 'vote') {
    return allowedFeatures.has('poll') && teams.length > 0 && voteConfig && (voteConfig.status === 'OPEN' || voteConfig.resultsPublished)
      ? { kind: 'vote', status: voteConfig.status, at, revision, ...(voteConfig.title ? { title: voteConfig.title } : {}) } : null;
  }
  if (value.kind === 'lucky') {
    const config = object(source.luckyConfig);
    return allowedFeatures.has('draw') && Number.isInteger(config.min) && Number.isInteger(config.max) ? { kind: 'lucky', at, revision } : null;
  }
  return null;
}

// 퀴즈 순위 장면(대형 화면 「퀴즈 순위 공개」): 서버의 하나뿐인 순위 규칙(server/quiz-score.js) 그대로 상위 10명.
// 이름·소속은 럭키드로우 당첨자 공개와 같은 규칙(운영자가 띄운 뒤에만, 저장된 이름·소속 그대로, 지운·취소 참가자 제외)이고,
// 순위·정답 수 밖의 것(참가자 id·응답 시각·연락처)은 싣지 않는다. 화면에 띄웠고 가리지 않았을 때만 만든다.
// 퀴즈 하나의 실행 팝업에서 띄운 순위(display.setId)는 그 퀴즈의 문제만 세고 그 이름을 함께 싣는다.
const QUIZ_RANK_SHOWN = 10;
function publicQuizRank(source, display) {
  if (object(display).type !== 'quizrank' || object(display).hidden === true) return null;
  const setId = text(object(display).setId, 120);
  const set = setId ? array(object(source).quizSets).find((item) => object(item).id === setId) : null;
  if (setId && !set) return null;
  const ranking = quizRanking(object(source), set ? array(set.moduleIds) : undefined);
  const people = new Map(array(object(source).participants).filter((person) => person && typeof person === 'object').map((person) => [String(person.id), person]));
  return {
    ...(set ? { title: text(set.title, 40) } : {}),
    quizCount: ranking.quizCount,
    rows: ranking.rows.slice(0, QUIZ_RANK_SHOWN).map((row) => {
      const company = text(object(people.get(String(row.participantId))).company, 160);
      return { rank: row.rank, name: text(row.name, 120), ...(company ? { company } : {}), score: row.score };
    }),
  };
}

// 여러 개 고르는 투표를 TV에 띄웠을 때만: 보기 이름과 참여한 사람 수, 결과를 공개했으면 보기마다의 표 수. 누가 골랐는지는 싣지 않는다.
function publicVoteBoard(source, display) {
  if (object(display).type !== 'vote' || object(display).hidden === true) return null;
  const config = object(object(source).voteConfig);
  const published = config.resultsPublished === true;
  const votes = array(object(source).votes).filter((vote) => vote && Array.isArray(vote.picks));
  return {
    title: text(config.title, 80),
    status: config.status === 'OPEN' ? 'OPEN' : 'CLOSED',
    pickCount: Number.isInteger(config.pickCount) ? config.pickCount : 5,
    resultsPublished: published,
    voters: votes.length,
    options: array(object(source).teams).filter((team) => team && typeof team.id === 'string' && typeof team.name === 'string')
      .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
      .map((team) => ({ name: text(team.name, 80), ...(published ? { count: votes.filter((vote) => vote.picks.some((pick) => pick && pick.teamId === team.id)).length } : {}) })),
  };
}

// Safe mobile roulette view for the attendee client: the wheel needs prize
// identity and whether spinning is possible right now. `open` is computed
// server-side from status, schedule, and remaining inventory. Quantities,
// weights, and anyone's results never cross over.
function publicWheel(wheel, results, nowMs) {
  const { config } = wheel;
  const prizes = array(config.prizes)
    .filter((prize) => prize && typeof prize.id === 'string' && typeof prize.label === 'string')
    .map((prize, index) => ({
      id: text(prize.id, 120),
      tier: index + 1,
      label: text(prize.label, 80),
      ...(prize.noReward === true ? { noReward: true } : {}),
    }));
  const used = new Map();
  for (const item of results) {
    if (typeof item.prizeId !== 'string') continue;
    used.set(item.prizeId, (used.get(item.prizeId) || 0) + 1);
  }
  const schedule = rouletteSchedule(config);
  const inSchedule = schedule.valid && (schedule.start === null || nowMs >= schedule.start) &&
    (schedule.end === null || nowMs <= schedule.end);
  // Same selectability rule as the spin path (see rouletteEffectiveWeight
  // in server/commands/attendee-experience.js): finite prizes need
  // remaining stock (explicit weight replaces the remaining-count weight,
  // 0 pauses), unlimited prizes need their explicit positive weight.
  // Anything else reads as not open rather than as a false sold-out.
  const open = array(config.prizes).some((prize) => {
    if (!prize || typeof prize.id !== 'string') return false;
    const usedCount = used.get(prize.id) || 0;
    if (prize.quantity === null || prize.quantity === undefined) {
      return Number.isInteger(prize.weight) && prize.weight > 0;
    }
    const remaining = Number(prize.quantity) - usedCount;
    if (!Number.isFinite(remaining) || remaining <= 0) return false;
    if (prize.weight === null || prize.weight === undefined) return true;
    return Number.isInteger(prize.weight) && prize.weight > 0;
  });
  const status = config.status === 'OPEN' ? 'OPEN' : config.status === 'DRAFT' ? 'DRAFT' : 'CLOSED';
  // Over for attendees: closed after somebody spun, every prize gone, or past its end. A wheel that was made but never opened
  // (stored CLOSED by older saves) is not over; the console calls it ready, so nothing says it is there yet.
  const stockGone = prizes.length > 0 && array(config.prizes).every((prize) => prize && prize.quantity !== null &&
    prize.quantity !== undefined && !(Number(prize.quantity) - (used.get(prize.id) || 0) > 0));
  const past = schedule.valid && schedule.end !== null && nowMs > schedule.end;
  // Made but never opened: only that it is not open leaves the server, not its name, prizes or times.
  if (status !== 'OPEN' && !used.size) return { status, ended: false, startsAt: null, endsAt: null, scheduleNeedsReview: false, open: false, prizes: [] };
  return {
    ...(wheel.name ? { name: text(wheel.name, 80) } : {}),
    status,
    ended: status === 'CLOSED' ? used.size > 0 : status === 'OPEN' && (stockGone || past),
    startsAt: typeof config.startsAt === 'string' ? config.startsAt.slice(0, 64) : null,
    endsAt: typeof config.endsAt === 'string' ? config.endsAt.slice(0, 64) : null,
    scheduleNeedsReview: !schedule.valid,
    open: config.status === 'OPEN' && inSchedule && open,
    prizes,
  };
}

// 룰렛을 TV에 띄웠을 때만: 휴대폰과 같은 돌림판(이름·경품 이름·지금 돌릴 수 있는지)과, TV에서 마지막으로 돌린 결과.
// 휴대폰에서 누가 무엇을 받았는지, 남은 수량, 나오는 정도는 싣지 않는다.
function publicStageWheel(source, display, nowMs) {
  if (object(display).type !== 'roulette' || object(display).hidden === true) return null;
  const wheel = wheelOf(source, object(display).rouletteId);
  if (!wheel) return null;
  const last = stageResults(source, wheel.id).at(-1);
  const at = last ? Date.parse(last.at) : Number.NaN;
  return {
    ...publicWheel(wheel, wheelResults(source, wheel.id), nowMs),
    last: Number.isFinite(at) ? { prizeId: text(last.prizeId, 120), at: new Date(at).toISOString(), landAt: new Date(at + WHEEL_TURN_MS).toISOString() } : null,
  };
}

function publicWorkspace(value, event, participant = null) {
  const nowMs = Date.now();
  const source = object(value);
  const attendeeId = participant && participant.id;
  const fields = array(source.publishedFields).map(publicField).filter((field) => field.id && field.label);
  const allowedFeatures = new Set(array(event.features));
  const quizzes = quizByQuestion(source);
  const modules = array(source.modules)
    .filter((module) => module && module.published === true && module.status !== 'DRAFT' && allowedFeatures.has(module.type))
    .map((module) => publicModule(module, source.responses, attendeeId, nowMs, quizzes.get(module.id)));
  const qaModuleIds = new Set(modules.filter((module) => module.type === 'qa').map((module) => module.id));
  const questions = array(source.questions)
    .filter((question) => question && qaModuleIds.has(question.moduleId) && (
      question.approved === true || (attendeeId && question.participantId === attendeeId)
    ))
    .map((question) => publicQuestion(question, !!attendeeId && question.participantId === attendeeId, attendeeId));
  const notices = array(source.notices).filter((item) => item && item.published === true).map((item) => ({
    ...pick(item, ['id', 'title', 'body', 'pinned', 'color', 'textColor', 'at']),
    published: true,
  }));
  const program = array(source.program).filter((item) => item && item.published === true).map((item) => {
    const attachment = publicAttachment(item.attachment);
    const image = publicProgramImage(item.image);
    return {
      ...pick(item, ['id', 'title', 'date', 'start', 'end', 'place', 'location', 'description', 'speaker', 'speakers']),
      ...(attachment ? { attachment } : {}),
      ...(image ? { image } : {}),
      published: true,
    };
  });
  const own = (items) => array(items).filter((item) => item && attendeeId && item.participantId === attendeeId);
  const teams = array(source.teams)
    .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
    .map((item) => pick(item, ['id', 'name', 'order']));
  // Safe vote settings for the attendee client: exact pick count, open/close
  // state, and whether counts are published. Projected only when the poll
  // feature is on and an operator config exists; null means legacy mode
  // (up to 5 picks, counts visible). No voter identity ever crosses over.
  const voteConfigSource = allowedFeatures.has('poll') &&
    source.voteConfig && typeof source.voteConfig === 'object' && !Array.isArray(source.voteConfig)
    ? source.voteConfig
    : null;
  const voteConfig = voteConfigSource
    ? {
      pickCount: Number.isInteger(voteConfigSource.pickCount) ? voteConfigSource.pickCount : 5,
      status: voteConfigSource.status === 'OPEN' ? 'OPEN' : 'CLOSED',
      resultsPublished: voteConfigSource.resultsPublished === true,
      ...(text(voteConfigSource.title, 80) ? { title: text(voteConfigSource.title, 80) } : {}),
    }
    : null;
  // Interim counts stay hidden while the operator has a vote config but has
  // not published results. Workspaces without a config keep the legacy
  // behavior (counts visible) so existing events do not change shape.
  const voteCounts = {};
  const countsPublished = !voteConfigSource || object(voteConfigSource).resultsPublished === true;
  if (countsPublished) {
    for (const vote of array(source.votes)) {
      if (!vote || !Array.isArray(vote.picks)) continue;
      for (const pick of vote.picks) {
        if (!pick || typeof pick.teamId !== 'string') continue;
        const rank = Number(pick.rank);
        if (!voteCounts[pick.teamId]) voteCounts[pick.teamId] = { count: 0, ranks: { 1: 0, 2: 0, 3: 0 } };
        voteCounts[pick.teamId].count += 1;
        if ([1, 2, 3].includes(rank)) voteCounts[pick.teamId].ranks[rank] += 1;
      }
    }
  }
  const ownVote = attendeeId
    ? array(source.votes).find((item) => item && item.participantId === attendeeId) || null
    : null;
  const ownLucky = attendeeId
    ? array(source.luckyNumbers).find((item) => item && item.participantId === attendeeId) || null
    : null;
  const ownSpin = (id) => {
    const mine = attendeeId ? wheelResults(source, id).find((item) => item.participantId === attendeeId) : null;
    return mine ? pick(mine, ['tier', 'label', 'at', 'rewardId', 'noReward']) : null;
  };
  // The event's original roulette. Null when the draw feature is off or no
  // operator config exists (legacy rows); the caller's own persisted result
  // stays under `roulette`.
  const firstWheel = allowedFeatures.has('draw') ? wheelOf(source, '') : null;
  const rouletteView = firstWheel ? publicWheel(firstWheel, wheelResults(source, ''), nowMs) : null;
  // The ones made after it, each with its own name and the caller's result.
  // One that is made but was never opened is not there yet, name included.
  const roulettes = (allowedFeatures.has('draw') ? wheelsOf(source) : []).flatMap((wheel) => {
    if (!wheel.id) return [];
    const view = publicWheel(wheel, wheelResults(source, wheel.id), nowMs);
    return view.status === 'OPEN' || view.ended ? [{ id: text(wheel.id, 120), ...view, result: ownSpin(wheel.id) }] : [];
  });
  const pendingReveals = pendingRevealOutcomes(source);
  // 화면이 도는 동안 숫자를 굴릴지 정하는 값: 번호를 받은 사람이 있거나 번호로 뽑는 추첨이다(번호 자체는 나가지 않는다).
  const luckyIssued = array(source.luckyNumbers).some((item) => item && Number.isInteger(item.number));
  const drawPrograms = array(source.drawPrograms)
    .filter((item) => allowedFeatures.has('draw') && item && typeof item.id === 'string' && item.published === true)
    .map((item) => ({
      ...pick(item, ['id', 'name', 'quota', 'moduleId', 'status', 'published', 'drawnAt']),
      ...(item.requireEntry === true ? { requireEntry: true } : {}),
      ...(item.eligibility !== 'COMPANY' && (luckyIssued || item.requireLuckyNumber === true) ? { numbered: true } : {}),
      winnerCount: array(item.winners).filter((winner) => winner && !winner.cancelled).length,
      winners: array(item.winners)
        .filter((winner) => winner && !winner.cancelled && (typeof winner.name === 'string' || typeof winner.company === 'string'))
        .map((winner) => publicWinner(winner, nowMs, typeof winner.outcomeId === 'string' && pendingReveals.has(winner.outcomeId))),
    }));
  const photos = array(source.photos).filter((item) => item && (
    item.status === 'APPROVED' || (attendeeId && item.participantId === attendeeId)
  ))
    .map((item) => publicPhoto(item, Boolean(attendeeId && item.participantId === attendeeId))).filter(Boolean);
  const posts = array(source.posts).filter((item) => item && (
    item.status === 'APPROVED' || (attendeeId && item.participantId === attendeeId)
  )).map((item) => publicPost(item, Boolean(attendeeId && item.participantId === attendeeId)));
  const answers = participant && object(participant.answers);
  const allowedAnswerIds = new Set(fields.map((field) => field.id));
  const projectedParticipant = participant ? {
    ...pick(participant, [
      'id', 'name', 'company', 'phone', 'email', 'group', 'registrationType', 'status', 'inside',
      'everIn', 'ticket', 'ticketExpiresAt', 'revoked', 'paymentStatus', 'createdAt',
    ]),
    answers: Object.fromEntries(Object.entries(answers).filter(([key]) => allowedAnswerIds.has(key)).map(([key, answer]) => [key, publicValue(answer)])),
    consent: participant.consent && typeof participant.consent === 'object'
      ? pick(object(participant.consent), ['version', 'at'])
      : null,
  } : null;

  const venue = object(source.venue);
  const venueMap = object(venue.map);
  const venueImage = object(venueMap.image);
  const venueFileId = text(venueImage.fileId, 160);
  const venueMapAlt = text(venueMap.alt, 240);
  // The page-only display setting does not control the separately operated
  // venue screen footer. The feature toggle disables both surfaces.
  const venueEnabled = allowedFeatures.has('venue');
  const venueVisible = venueEnabled && object(object(source.pageExperience).published).showVenue !== false;
  const publishedVenueMap = venueVisible && /^[A-Za-z0-9_-]{1,160}$/.test(venueFileId) && venueMapAlt.trim()
    ? { image: { fileId: venueFileId }, alt: venueMapAlt } : null;
  // The timetable picture goes public on save, but follows the page-level
  // 프로그램 visibility switch like the schedule itself.
  const timetable = object(source.timetable);
  const timetableFileId = text(object(timetable.image).fileId, 160);
  const timetableAlt = text(timetable.alt, 240);
  const publishedTimetable = object(object(source.pageExperience).published).showPrograms !== false &&
    /^[A-Za-z0-9_-]{1,160}$/.test(timetableFileId) && timetableAlt.trim()
    ? { image: { fileId: timetableFileId }, alt: timetableAlt } : null;
  // Attendee pages never need desk records; a desk is only named by its own poster.
  const desks = [];
  const booths = array(source.booths).map((booth) => {
    const projected = pick(booth, [
      'id', 'name', 'zone', 'status', 'capacity', 'limit', 'used', 'startsAt', 'endsAt', 'ticketKind', 'ticketQty',
    ]);
    const own = String(object(booth).authMode || '').toUpperCase();
    if (own === 'SELF' || own === 'STAFF') projected.authMode = own;
    // Only the file id of a booth's stamp image is public, and only while stamps are on.
    const fileId = text(object(object(booth).stampImage).fileId, 160);
    return allowedFeatures.has('stamp') && /^[A-Za-z0-9_-]{1,160}$/.test(fileId) ? { ...projected, stampImage: { fileId } } : projected;
  });
  const venueScenes = allowedFeatures.has('screen') ? shownScenes(source, source.display) : [];
  const venueDisplay = publicDisplay(allowedFeatures.has('screen') ? source.display : null, modules, venueScenes, source);
  const workspace = {
    participants: projectedParticipant ? [projectedParticipant] : [],
    fields: [],
    publishedFields: fields,
    formVersion: Number(source.publishedVersion) || 0,
    publishedVersion: Number(source.publishedVersion) || 0,
    registrationOpen: source.registrationOpen === true,
    approvalRequired: source.approvalRequired === true,
    // Capacity reached: the form can say so before the attendee fills it in.
    full: signupFull(source, event),
    consentText: text(source.consentText, 3000),
    consentVersion: Number(source.consentVersion) || 1,
    // Always projected (independent of the venue feature); '' when unset.
    participantContact: text(source.participantContact, 200),
    notices,
    program,
    ...(publishedTimetable ? { timetable: publishedTimetable } : {}),
    venue: {
      name: venueEnabled ? text(venue.name, 200) : '',
      address: venueEnabled ? text(venue.address, 1000) : '',
      directions: venueEnabled ? text(venue.directions, 2000) : '',
      contact: venueEnabled ? text(venue.contact, 500) : '',
      description: venueEnabled ? text(venue.description, 2000) : '',
      ...(publishedVenueMap ? { map: publishedVenueMap } : {}),
    },
    groups: [],
    desks,
    booths,
    ...(allowedFeatures.has('stamp') ? {boothMap:{published:publicBoothMap(source.boothMap,booths)}} : {}),
    assignments: [],
    checks: [],
    // A corrected (wrongly scanned) stamp no longer counts for the attendee.
    visits: own(source.visits).filter((item) => item && item.corrected !== true).map((item) => pick(item, ['id', 'boothId', 'participantId', 'at', 'delta', 'balanceAfter'])),
    // Only the viewer's own balance is derived; other attendees' visits are never in `source`.
    ...(allowedFeatures.has('stamp') && attendeeId ? { ticketBalance: ownTicketBalance(source, attendeeId) } : {}),
    modules,
    // The attendee's own score on revealed quizzes only; null otherwise.
    quizScore: attendeeId ? ownQuizScore(
      array(source.modules).filter((module) => module && module.published === true && module.status !== 'DRAFT' && allowedFeatures.has(module.type)),
      source.responses, attendeeId) : null,
    responses: own(source.responses).map((item) => ({
      ...pick(item, ['id', 'moduleId', 'participantId', 'answer', 'comment', 'at']),
      // Own result only after the answer is public; never the raw grade field.
      ...(() => {
        const quiz = modules.find((module) => module.id === item.moduleId && module.type === 'quiz' && module.revealed === true);
        const stored = array(source.modules).find((module) => module && module.id === item.moduleId);
        return quiz && stored ? { result: manualOrAuto(item, stored) ? 'CORRECT' : 'INCORRECT' } : {};
      })(),
      ...(item.ratings && typeof item.ratings === 'object' ? { ratings: publicValue(item.ratings) } : {}),
    })),
    // 응모한 추첨 id: 본인 응모만. 다른 참가자의 응모는 어디에도 싣지 않는다.
    enteredModuleIds: own(source.drawEntries).map((item) => text(item.moduleId, 120)),
    questions,
    photos,
    posts,
    messages: [],
    reports: [],
    payments: own(source.payments).map((item) => pick(item, ['id', 'participantId', 'amount', 'status', 'at'])),
    // A draw reward stays unseen until its winner's identity is revealed.
    rewards: own(source.rewards).filter((item) => !drawRewardHidden(source, item, nowMs, pendingReveals)).map((item) => ({
      ...pick(item, ['id', 'participantId', 'name', 'status', 'at']), ...drawWin(source, item),
    })),
    teams,
    voteCounts,
    voteConfig,
    voteSubmitted: Boolean(ownVote),
    ownVote: ownVote ? pick(ownVote, ['id', 'picks', 'at']) : null,
    ...(allowedFeatures.has('draw') ? { luckyDigits: luckyDigits(source) } : {}),
    // 이벤트마다의 꾸미기는 참가자에게 이미 보이는 이벤트의 것만 나간다: 아직 열지 않은 룰렛의 제목이 먼저 보이지 않게.
    liveStyle: allowedFeatures.has('screen') ? publicLiveStyle(source.liveStyle, new Set([
      ...modules.map((module) => module.id),
      ...(rouletteView && (rouletteView.status === 'OPEN' || rouletteView.ended) ? [liveStyleRules.wheelTarget('')] : []),
      ...roulettes.map((wheel) => liveStyleRules.wheelTarget(wheel.id)),
      ...publicGroupTargets(source, modules, quizzes, voteConfig, teams),
    ])) : null,
    drawStyle: allowedFeatures.has('draw') ? publicDrawStyle(source.drawStyle) : null,
    lucky: ownLucky ? pick(ownLucky, ['number', 'at']) : null,
    roulette: ownSpin(''),
    rouletteView,
    roulettes,
    drawPrograms,
    audit: [],
    ...(allowedFeatures.has('quiz') ? publicQuizLive(source) : {}),
    display: venueDisplay,
    scenes: venueScenes,
    // 참가자 휴대폰에 지금 띄운 것(콘솔 「참가자 휴대폰」 실행): 참가자가 이미 볼 수 있는 것을 가리킬 때만, 종류·id·이름·시각만.
    spotlight: publicSpotlight(source, modules, allowedFeatures, voteConfig, teams),
    ...(allowedFeatures.has('quiz') && venueDisplay.type === 'quizrank' ? { quizRank: publicQuizRank(source, venueDisplay) } : {}),
    ...(allowedFeatures.has('poll') && venueDisplay.type === 'vote' ? { voteBoard: publicVoteBoard(source, venueDisplay) } : {}),
    ...(allowedFeatures.has('draw') && venueDisplay.type === 'roulette' ? { stageWheel: publicStageWheel(source, venueDisplay, nowMs) } : {}),
    // The stage spin of the draw the board shows (RT-06): { programId, startedAt } on the server clock,
    // only while that draw scene is on air and not masked; null otherwise. Rules: server/draw-spin.js.
    ...(allowedFeatures.has('draw') ? { drawSpin: publicDrawSpin(source, venueDisplay, nowMs, allowedFeatures) } : {}),
    branding: publicPage(source, new Set(modules.map(module => module.id))).branding,
    pageExperience: publicPage(source, new Set(modules.map(module => module.id))).pageExperience,
    stampMode: source.stampMode === 'SELF' ? 'SELF' : 'STAFF',
    // The stamp-tour goal is event information (how many booths, which prize),
    // shown on every stamp tab; whether a prize was earned stays in own rewards.
    // Only when a completion can actually pay out (stamp and reward both on).
    ...(allowedFeatures.has('stamp') && allowedFeatures.has('reward') && stampGoalProjection(source.stampGoal) ? { stampGoal: stampGoalProjection(source.stampGoal) } : {}),
    // Same reading as the entry scan and settings: only an explicit false blocks.
    allowReentry: source.allowReentry !== false,
    price: Math.max(0, Number(source.price) || 0),
    verificationRequired: source.verificationRequired === true,
  };
  return workspace;
}

function publicBoothMap(value,booths) {
  const published = object(object(value).published);
  const image = publicImage(published.image);
  const sourceImage = object(published.image);
  if (!image || !image.fileId || !Number.isSafeInteger(published.version) || published.version < 1 ||
      !Number.isInteger(sourceImage.width) || !Number.isInteger(sourceImage.height) ||
      sourceImage.width < 1 || sourceImage.height < 1 || sourceImage.width > 10000 || sourceImage.height > 10000) return null;
  const ids = new Set(booths.map(b => b.id)); const seen = new Set();
  const points = array(published.points).filter(p => {
    if (!p || !ids.has(p.boothId) || seen.has(p.boothId) || typeof p.x !== 'number' || typeof p.y !== 'number' ||
        !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return false;
    seen.add(p.boothId); return true;
  }).map(p => ({boothId:p.boothId,x:p.x,y:p.y}));
  return {version:published.version,image:{...image,width:sourceImage.width,height:sourceImage.height},points,publishedAt:text(published.publishedAt,64)};
}

function validParticipant(participant, token, now) {
  if (!participant || participant.ticket !== token || participant.revoked === true || participant.cancelled === true || String(participant.status || '').toUpperCase() === 'CANCELLED') return false;
  const expiresAt = Date.parse(participant.ticketExpiresAt);
  return Number.isFinite(expiresAt) && expiresAt > now;
}

// The anonymous answer is the same for the whole room, so it is made once per version of the row. Reveals and countdowns
// inside it move with the clock: a quarter of a second is the most an answer may lag behind them.
const PUBLIC_ANSWER_MS = 250;
const publicAnswers = new WeakMap();

function createPublicEvents(database) {
  const rows = sharedRowsOf(database);
  const findBySlug = (slug) => rows.read(slug);

  async function loadPublicEvent(slugValue) {
    const slug = String(slugValue || '');
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)) return null;
    const row = await findBySlug(slug);
    if (!row) return null;
    const moment = Math.floor(Date.now() / PUBLIC_ANSWER_MS);
    const made = publicAnswers.get(row);
    if (made && made.moment === moment) return made.answer;
    const event = publicEvent(row);
    const answer = event ? { event, workspace: publicWorkspace(row.workspace_payload, event) } : null;
    publicAnswers.set(row, { moment, answer });
    return answer;
  }

  async function loadTvScenes(slug) {
    const row = await findBySlug(String(slug || ''));
    return row ? tvScenes(object(row.workspace_payload)) : [];
  }

  async function loadTicket(eventSlugValue, tokenValue) {
    const slug = String(eventSlugValue || '');
    const token = String(tokenValue || '');
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug) || !TICKET_TOKEN.test(token)) return null;
    const row = await findBySlug(slug);
    if (!row) return null;
    const event = publicEvent(row);
    if (!event) return null;
    const source = object(row.workspace_payload);
    const participant = array(source.participants).find((item) => validParticipant(item, token, Date.now()));
    if (!participant) return null;
    const workspace = publicWorkspace(source, event, participant);
    return { event, workspace, participant: workspace.participants[0] };
  }

  // Session-granted read: the caller already proved browser-session
  // ownership of this participant. Active participants get the same payload
  // as the bearer path (including the QR token, kept in tab memory by the
  // client); cancelled/revoked/expired ones get a status-only record so the
  // screen can explain instead of dead-ending, without usable admission.
  function projectParticipantTicket(row, participantIdValue, expectedPhone) {
    const participantId = String(participantIdValue || '');
    if (!row || !participantId) return null;
    const event = publicEvent(row);
    if (!event) return null;
    const source = object(row.workspace_payload);
    const participant = array(source.participants).find((item) => item && item.id === participantId);
    if (!participant) return null;
    if (expectedPhone !== undefined) {
      const normalized = String(expectedPhone).replace(/\D/g, '');
      if (normalized !== String(participant.phone || '').replace(/\D/g, '')) return null;
    }
    const usable = String(participant.status || '').toUpperCase() !== 'CANCELLED' && participant.cancelled !== true &&
      participant.revoked !== true &&
      (() => {
        const expiresAt = Date.parse(participant.ticketExpiresAt);
        return Number.isFinite(expiresAt) && expiresAt > Date.now();
      })();
    const workspace = publicWorkspace(source, event, usable ? participant : null);
    if (usable) return { event, workspace, participant: workspace.participants[0] };
    return {
      event,
      workspace,
      participant: {
        id: participant.id,
        name: typeof participant.name === 'string' ? participant.name : '',
        status: String(participant.status || '').toUpperCase() === 'CANCELLED' ? 'CANCELLED' : '상태 확인 필요',
        paymentStatus: typeof participant.paymentStatus === 'string' ? participant.paymentStatus : '',
        inside: false,
        everIn: participant.everIn === true,
        revoked: participant.revoked === true,
      },
    };
  }

  async function loadParticipantTicket(eventSlugValue, participantIdValue, expectedPhone) {
    const slug = String(eventSlugValue || '');
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)) return null;
    return projectParticipantTicket(await findBySlug(slug), participantIdValue, expectedPhone);
  }

  // Browser-session entry to the ticket above: matches one of the session's
  // per-event grants against this event. No grant, no read; a photographed
  // QR alone mints nothing because no endpoint exchanges a ticket token for
  // a session.
  async function loadSessionTicket(eventSlugValue, cookieHeader, expectedPhone) {
    const slug = String(eventSlugValue || '');
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)) return null;
    const identity = await database.query('SELECT id FROM events WHERE slug = $1 LIMIT 1', [slug]);
    const eventId = identity.rows[0]?.id;
    if (!eventId) return null;
    const token = cookieToken(cookieHeader, eventId);
    if (!token) return null;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    // A single SQL statement observes the session, event, and workspace in
    // one PostgreSQL snapshot. An old grant captured before cancellation can
    // therefore never be combined with a newly approved participant ticket.
    // The shared copy is used only when this same statement saw its version.
    const observe = async (columns) => (await database.query(
      `SELECT ${columns}, s.grants
       FROM events e JOIN event_workspaces w ON w.event_id = e.id
       JOIN attendee_sessions s ON s.token_hash = $2 AND s.expires_at > now()
       WHERE e.slug = $1 AND e.id = $3 LIMIT 1`,
      [slug, tokenHash, eventId]
    )).rows[0];
    let seen = await observe(`${ROW_MARK} AS mark`);
    if (!seen) return null;
    let row = rows.match(slug, seen.mark);
    if (!row) {
      seen = await observe(`e.id, e.slug, e.payload, ${WITHOUT_LOG} AS workspace_payload`);
      if (!seen) return null;
      row = seen;
    }
    const grant = array(seen.grants).find((item) => item && typeof item.eventId === 'string' &&
      item.eventId === String(row.id) && typeof item.participantId === 'string') || null;
    if (!grant || !grant.participantId || typeof grant.phone !== 'string') return null;
    if (expectedPhone !== undefined && String(expectedPhone).replace(/\D/g, '') !== grant.phone.replace(/\D/g, '')) return null;
    return projectParticipantTicket(row, grant.participantId, grant.phone);
  }

  return { loadPublicEvent, loadTvScenes, loadTicket, loadParticipantTicket, loadSessionTicket };
}

module.exports = { createPublicEvents, publicEvent, publicWorkspace, publicDisplay, publicQuizRank, publicVoteBoard, publicWheel, publicStageWheel, shownScenes, validParticipant };
