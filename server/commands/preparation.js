'use strict';

const { archivePreconditions } = require('../archive-preconditions');

const { ticketExpiry, ticketReviewState } = require('../ticket-lifetime');
const { hashTicket } = require('./shared.ts');

const { isCalendarDate, toCapacityNumber, isIntegerCapacity } = require('../validation');
const {
  defaultHomeStyle,
  normalizeHomeStyle,
  validateHomeStyleUpdate,
  assertPublishableHomeStyle,
} = require('../attendee-home-style');
const { normalizeHomeMenus, validateHomeMenus } = require('../attendee-home-menus');
const { enteredTagline } = require('../page-intro');
const { eulParticle } = require('../../apps/web/lib/korean-particle.cjs');
const { parseEventFormatInput } = require('../state');
const { contentDraft, noticeComesOut, saveContent, publishContent, publishReviewedContent } = require('../content-publication');
const { ensureConsentNotice } = require('../consent-notices');
const { parseNoticeColor, contrastRatio, MIN_CONTRAST } = require('../notice-color');
const { followEventDate } = require('../message-schedule-anchor');
const { bodyImageIds, MAX_BODY_IMAGES } = require('../rich-text');
const { dropNotice } = require('../notice-display');

const COMMANDS = new Set([
  'event.update',
  'event.basics.save',
  'event.features',
  'event.stage',
  'contact.save',
  'field.save',
  'field.move',
  'field.delete',
  'form.publish',
  'form.close',
  'group.save',
  'group.assign',
  'notice.save',
  'notice.publish',
  'notice.publish-reviewed',
  'notice.delete',
  'program.save',
  'program.publish',
  'program.publish-reviewed',
  'program.delete',
  'timetable.save',
  'venue.save',
  'venue.publish',
  'venue.publish-reviewed',
  'branding.save',
  'attendee.page.save',
  'attendee.page.publish',
  'attendee.page.publish-reviewed',
]);

const FEATURES = new Set([
  'poll', 'quiz', 'qa', 'draw', 'survey', 'stamp', 'photo', 'board', 'venue', 'screen', 'payment', 'reward',
]);
const STAGES = ['DRAFT', 'READY', 'LIVE', 'ENDED', 'ARCHIVED'];
const FIELD_TYPES = new Set(['text', 'email', 'select', 'checkbox']);

// Optional guard for newer editors. Legacy callers that omit it keep their
// existing contract; receipt replay still precedes command execution.
function guardFormVersion(ctx, input) {
  if (input.expectedFormVersion === undefined) return;
  if (!Number.isSafeInteger(input.expectedFormVersion) || input.expectedFormVersion < 0) {
    throw ctx.fail(400, '양식 버전을 확인하세요', 'expectedFormVersion');
  }
  if (input.expectedFormVersion !== (Number(ctx.workspace.formVersion) || 0)) {
    throw ctx.fail(409, '신청 항목이 변경되었습니다. 최신 항목을 확인한 뒤 다시 저장하세요', 'expectedFormVersion');
  }
}

function requireText(ctx, value, label, max, field) {
  const result = ctx.clean(value, max);
  if (!result) throw ctx.fail(400, `${label}${eulParticle(label)} 입력하세요`, field);
  return result;
}

function time(value) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
}

function options(value) {
  const rows = Array.isArray(value)
    ? value
    : String(value || '').split(/\r?\n/);
  return rows.map((item) => String(item || '').trim()).filter(Boolean);
}

// Owner decision 2026-11-25: going live needs somewhere to check people in, not a staff
// account assigned to it. An operator may run the desk from their own laptop; assignment is
// only how a separate staff account gets access (server/commands/operations.js still checks it).
function hasOpenEntryDesk(workspace) {
  return (Array.isArray(workspace.desks) ? workspace.desks : []).some((desk) => desk
    && desk.open !== false && String(desk.action || '').toUpperCase() === 'IN');
}

async function transitionStage(ctx, nextStage) {
  const stage = ctx.clean(nextStage, 24).toUpperCase();
  const current = ctx.clean(ctx.event.stage, 24).toUpperCase();
  const currentIndex = STAGES.indexOf(current);
  const nextIndex = STAGES.indexOf(stage);
  if (nextIndex < 0) throw ctx.fail(400, '진행 단계를 확인하세요', 'stage');
  if (nextIndex < currentIndex) throw ctx.fail(409, '행사 진행 단계는 이전 상태로 되돌릴 수 없습니다');
  // A running quiz owns the board and the phones; ending or archiving the event under it would strand it.
  if (['ENDED', 'ARCHIVED'].includes(stage) && stage !== current && ctx.workspace.quizLive && ctx.workspace.quizLive.active === true) {
    throw ctx.fail(409, '퀴즈 진행을 먼저 종료하세요', undefined, 'QUIZ_LIVE_ACTIVE');
  }
  if (stage === 'LIVE' && current !== 'LIVE') {
    if (!hasOpenEntryDesk(ctx.workspace)) {
      throw ctx.fail(409, '입장을 받는 출입구를 하나 이상 여세요');
    }
  }
  if (stage === 'ARCHIVED') {
    const preconditions = archivePreconditions(ctx.rawWorkspace);
    if (!preconditions.participantsAvailable || !preconditions.registrationAvailable || !preconditions.modulesAvailable) {
      const missing = [!preconditions.participantsAvailable ? '참가자' : '', !preconditions.registrationAvailable ? '접수' : '', !preconditions.modulesAvailable ? '참여 콘텐츠' : ''].filter(Boolean).join(' · ');
      throw ctx.fail(409, `${missing} 상태를 확인할 수 없어 보관하지 못했습니다. 조직 관리자에게 문의하세요.`, undefined, 'ARCHIVE_PRECONDITIONS_UNAVAILABLE');
    }
    if (preconditions.registrationOpen || preconditions.openModules > 0) {
      throw ctx.fail(409, '접수와 참여 콘텐츠를 닫은 뒤 보관하세요');
    }
  }
  ctx.event.stage = stage;
}

// A postponement must not invalidate issued tickets before the new event.
// Only currently valid bearers may be extended: an expired, cancelled,
// revoked or malformed record is never brought back to life by editing dates.
async function extendValidTickets(ctx, eventDate) {
  const now = Date.parse(ctx.now);
  const expiry = ticketExpiry({ date: eventDate }, now);
  const expiryMs = Date.parse(expiry);
  const rows = [];
  const people = [];
  let review = 0;
  for (const person of ctx.workspace.participants) {
    if (!person || typeof person !== 'object' || Array.isArray(person) || typeof person.id !== 'string' || !person.id) {
      throw ctx.fail(409, '확인할 수 없는 참가자 기록이 있어 일정을 저장할 수 없습니다. 참가자 정보를 확인하세요.', 'date', 'TICKET_PROJECTION_CONFLICT');
    }
    const state = ticketReviewState(person, now);
    if (state === 'cancelled') {
      // An active registration carrying a legacy cancellation flag is not a
      // normal cancellation. Keep it untouched but include it in the review
      // count so the operator can reconcile the conflicting record.
      if (String(person.status || '').toUpperCase() !== 'CANCELLED') review += 1;
      continue;
    }
    if (state !== 'valid') {
      review += 1;
      continue;
    }
    const currentExpiry = Date.parse(person.ticketExpiresAt);
    if (currentExpiry >= expiryMs) continue;
    rows.push({ id: person.id, hash: hashTicket(person.ticket), expiry });
    people.push(person);
  }
  if (rows.length) {
    let result;
    try {
      result = await ctx.client.query(
        `INSERT INTO tickets (participant_id, event_id, ticket_hash, revoked, expires_at, updated_at)
         SELECT row.id, $2, row.hash, false, row.expiry::timestamptz, now()
         FROM jsonb_to_recordset($1::jsonb) AS row(id text, hash text, expiry text)
         ON CONFLICT (participant_id) DO UPDATE
         SET ticket_hash = COALESCE(tickets.ticket_hash, EXCLUDED.ticket_hash),
             expires_at = EXCLUDED.expires_at, updated_at = now()
         WHERE tickets.event_id = EXCLUDED.event_id AND tickets.revoked = false
           AND (tickets.ticket_hash IS NULL OR tickets.ticket_hash = EXCLUDED.ticket_hash)
         RETURNING participant_id`, [JSON.stringify(rows), String(ctx.event.id)]);
    } catch (error) {
      if (error && ['23505', '21000'].includes(error.code)) {
        throw ctx.fail(409, '티켓 기록이 일치하지 않아 일정을 저장할 수 없습니다. 참가자 정보를 확인하세요.', 'date', 'TICKET_PROJECTION_CONFLICT');
      }
      throw error;
    }
    if (result.rowCount !== rows.length) {
      throw ctx.fail(409, '티켓 기록이 일치하지 않아 일정을 저장할 수 없습니다. 참가자 정보를 확인하세요.', 'date', 'TICKET_PROJECTION_CONFLICT');
    }
    for (const person of people) person.ticketExpiresAt = expiry;
  }
  return { extended: rows.length, review };
}

// 행사 날짜가 바뀌면 일정도 같은 날수만큼 함께 옮긴다(여러 날 행사는 간격을 유지).
// 게시본(date)과 초안(draft.date) 모두 옮기고 버전을 올려, 열려 있던 편집 화면이 예전 날짜로 덮어쓰지 못하게 한다.
function followProgramDates(workspace, fromDate, toDate) {
  if (!isCalendarDate(fromDate) || !isCalendarDate(toDate) || fromDate === toDate || !Array.isArray(workspace.program)) return 0;
  const delta = Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`);
  const shift = (value) => isCalendarDate(value) ? new Date(Date.parse(`${value}T00:00:00Z`) + delta).toISOString().slice(0, 10) : value;
  let moved = 0;
  for (const item of workspace.program) {
    if (!item || typeof item !== 'object') continue;
    item.date = shift(item.date);
    if (item.draft && typeof item.draft === 'object' && !Array.isArray(item.draft)) item.draft.date = shift(item.draft.date);
    item.version = (Number.isSafeInteger(item.version) && item.version >= 0 ? item.version : 0) + 1;
    moved += 1;
  }
  workspace.program.sort((left, right) => (String(left.date) + String(left.start)).localeCompare(String(right.date) + String(right.start)));
  return moved;
}

async function updateEvent(ctx, input) {
  const { event, workspace } = ctx;
  // Compare the editor's actual baseline, not the workspace revision: signups,
  // check-ins, and other unrelated work also change that revision. Older API
  // consumers may omit the optional guard. Receipt replay happens before here.
  if (ctx.command === 'event.basics.save' && input.expectedBasics === undefined) {
    throw ctx.fail(400, '확인한 행사 기본 정보를 다시 불러오세요', 'expectedBasics');
  }
  if (input.expectedBasics !== undefined) {
    const expected = input.expectedBasics;
    const text = (value) => typeof value === 'string' ? value : '';
    const current = {
      name: text(event.name), slug: text(event.slug), clientId: text(event.clientId),
      date: text(event.date), start: text(event.start) || '09:00', end: text(event.end) || '18:00',
      capacity: Number(event.capacity) || 0, price: Number(workspace.price) || 0,
      format: ['offline', 'online', 'hybrid'].includes(text(event.format)) ? text(event.format) : '',
      approvalRequired: workspace.approvalRequired === true,
      allowReentry: workspace.allowReentry !== false,
      verificationRequired: workspace.verificationRequired === true,
    };
    if (!expected || typeof expected !== 'object' || Array.isArray(expected) ||
      Object.keys(current).some((key) => !Object.hasOwn(expected, key) ||
        typeof expected[key] !== typeof current[key] ||
        (typeof current[key] === 'number' && !Number.isFinite(expected[key])))) {
      throw ctx.fail(400, '확인한 행사 기본 정보가 올바르지 않습니다', 'expectedBasics');
    }
    if (Object.keys(current).some((key) => expected[key] !== current[key])) {
      throw ctx.fail(409, '행사 기본 정보가 변경되었습니다. 최신 내용을 확인한 뒤 다시 저장하세요', 'expectedBasics', 'EVENT_BASICS_CHANGED');
    }
  }
  const name = requireText(ctx, input.name, '행사명', 100, 'name');
  const slug = requireText(ctx, input.slug === undefined ? event.slug : input.slug, '행사 주소 코드', 50, 'slug');
  const eventDate = requireText(ctx, input.date, '날짜', 10, 'date');
  const start = requireText(ctx, input.start, '시작 시간', 5, 'start');
  const end = requireText(ctx, input.end, '종료 시간', 5, 'end');
  const capacity = toCapacityNumber(input.capacity);
  const price = Number(input.price === undefined ? workspace.price : input.price);
  // 줄표로 시작하는 주소는 참가자 페이지가 열리지 않는다(server/public-events.js). 예전에 그렇게 저장된 행사의 다른 값은 그대로 고칠 수 있다.
  if (!(slug === event.slug ? /^[a-z0-9-]+$/ : /^[a-z0-9][a-z0-9-]*$/).test(slug)) throw ctx.fail(400, '행사 주소 코드를 확인하세요', 'slug');
  if (slug !== event.slug) {
    const duplicate = await ctx.client.query('SELECT 1 FROM events WHERE slug = $1 AND id <> $2 LIMIT 1', [slug, event.id]);
    if (duplicate.rowCount) throw ctx.fail(409, '이미 사용 중인 행사 주소 코드입니다', 'slug');
  }
  if (!isCalendarDate(eventDate)) throw ctx.fail(400, '행사 날짜 형식이 올바르지 않습니다', 'date');
  if (!time(start) || !time(end) || start >= end) throw ctx.fail(400, '종료 시간은 시작 시간보다 늦어야 합니다', 'end');
  if (!isIntegerCapacity(capacity)) throw ctx.fail(400, '정원은 0 이상의 정수로 입력하세요', 'capacity');
  const activeCount = workspace.participants.filter((person) => person.status !== 'CANCELLED').length;
  if (capacity > 0 && capacity < activeCount) throw ctx.fail(409, '현재 참가자 수보다 정원을 줄일 수 없습니다');
  if (!Number.isFinite(price) || price < 0) throw ctx.fail(400, '참가비는 0 이상이어야 합니다', 'price');

  // Format is display metadata only: omitted leaves the stored payload
  // untouched (legacy absent stays absent, stored values stay), '' deletes
  // the key (explicit clear to unspecified), and only the three lowercase
  // kinds store. Nothing else changes.
  const formatInput = parseEventFormatInput(input.format);
  if (formatInput !== undefined) {
    if (formatInput === null) {
      delete event.format;
    } else {
      event.format = formatInput;
    }
  }

  const clientId = input.clientId || event.clientId || null;
  if (clientId) {
    const client = await ctx.client.query('SELECT org_id FROM clients WHERE id = $1 LIMIT 1', [String(clientId)]);
    if (!client.rowCount) throw ctx.fail(400, '유효한 고객사를 선택하세요', 'clientId');
    const eventOrg = event.orgId || null;
    const clientOrg = client.rows[0].org_id || null;
    if (eventOrg && clientOrg && String(eventOrg) !== String(clientOrg)) {
      throw Object.assign(ctx.fail(409, '다른 조직의 고객사는 연결할 수 없습니다', 'clientId'), { code: 'ORGANIZATION_CONTEXT_CHANGED' });
    }
  }
  await transitionStage(ctx, input.stage === undefined ? event.stage : input.stage);
  const ticketImpact = (!isCalendarDate(event.date) || eventDate > event.date)
    ? await extendValidTickets(ctx, eventDate) : null;
  const dateChanged = eventDate !== event.date;
  const programsMoved = dateChanged ? followProgramDates(workspace, event.date, eventDate) : 0;
  Object.assign(event, { name, slug, date: eventDate, start, end, capacity, clientId });
  // Event-relative reservations follow the new date; see message-schedule-anchor.
  const scheduleFollow = dateChanged ? followEventDate(workspace, eventDate, { now: Date.now() }) : null;
  workspace.approvalRequired = input.approvalRequired === undefined
    ? workspace.approvalRequired === true
    : input.approvalRequired === true;
  workspace.allowReentry = input.allowReentry === undefined
    ? workspace.allowReentry !== false
    : input.allowReentry === true;
  workspace.verificationRequired = input.verificationRequired === undefined
    ? workspace.verificationRequired === true
    : input.verificationRequired === true;
  workspace.price = price;
  return { eventChanged: true, body: { event: { ...event },
    ...(ctx.command === 'event.basics.save' ? { ticketPolicyVersion: 1, ticketImpact } : ticketImpact ? { ticketImpact } : {}),
    ...(scheduleFollow && (scheduleFollow.moved || scheduleFollow.cancelled) ? { scheduleFollow: { moved: scheduleFollow.moved, cancelled: scheduleFollow.cancelled } } : {}),
    ...(programsMoved ? { programFollow: { moved: programsMoved } } : {}) } };
}

async function updateFeatures(ctx, input) {
  // Compare only the feature selection the editor saw, not unrelated event
  // or workspace revisions. The editor also carries hidden legacy features.
  // Legacy clients may omit this guard; receipt replay has already run.
  if (input.expectedFeatures !== undefined) {
    if (!Array.isArray(input.expectedFeatures) || input.expectedFeatures.some((feature) => typeof feature !== 'string')) {
      throw ctx.fail(400, '확인한 기능 목록이 올바르지 않습니다', 'expectedFeatures');
    }
    const expected = new Set(input.expectedFeatures);
    const current = new Set(ctx.event.features);
    if (expected.size !== current.size || [...expected].some((feature) => !current.has(feature))) {
      throw ctx.fail(409, '켜진 기능이 그사이 바뀌었습니다. 최신 내용을 확인한 뒤 다시 저장하세요', 'expectedFeatures', 'EVENT_FEATURES_CHANGED');
    }
  }
  if (input.features !== undefined && !Array.isArray(input.features)) {
    throw ctx.fail(400, '기능 목록 형식이 올바르지 않습니다', 'features');
  }
  const supplied = Array.isArray(input.features) ? input.features : [];
  if (supplied.some((feature) => typeof feature !== 'string' || !FEATURES.has(feature))) {
    throw ctx.fail(400, '알 수 없는 기능입니다', 'features');
  }
  const features = [...new Set(supplied)];
  ctx.event.features = features;
  return { eventChanged: true, body: { features } };
}

// Ids a custom registration item may never take. The public signup request
// carries each answer at the top level next to its envelope keys, so an item id
// must never equal an envelope key, a participant record key or a prototype key
// (compared case-insensitively). New ids are generated by the console as
// `field-<uuid>`; only HOME_FIELD_IDS below may be re-added under their own id.
const RESERVED_FIELD_IDS = new Set([
  '__proto__', 'constructor', 'prototype', 'email', 'group', 'answers', 'id', 'status',
  'paymentstatus', 'ticketexpiresat', 'qr', 'code', 'checks', 'createdat', 'registrationtype',
  'commandid', 'formversion', 'consent', 'verificationgrant', 'deskid', 'name', 'phone', 'ticket',
]);
// Attributes that already have their own place on the participant record: the
// item may be removed and added again, and the answer lands in that same place.
const HOME_FIELD_IDS = new Set(['company', 'email']);
const NEW_FIELD_ID_PATTERN = /^field-[A-Za-z0-9-]{1,94}$/;
const FIELD_ID_MAX = 100;

function saveField(ctx, input) {
  guardFormVersion(ctx, input);
  const rawId = input.id === undefined || input.id === null || input.id === '' ? ctx.makeId('field') : input.id;
  if (typeof rawId !== 'string' || rawId.length > FIELD_ID_MAX) {
    throw ctx.fail(400, '사용할 수 없는 항목 식별자입니다', 'id');
  }
  const id = ctx.clean(rawId, FIELD_ID_MAX);
  const knownField = ctx.workspace.fields.some((item) => item.id === id);
  const lowerId = id.toLowerCase();
  const baseId = ['name', 'phone'].includes(id) || HOME_FIELD_IDS.has(id);
  if (['__proto__', 'constructor', 'prototype'].includes(lowerId) ||
      (!knownField && !baseId && (RESERVED_FIELD_IDS.has(lowerId) || !NEW_FIELD_ID_PATTERN.test(id))) ||
      (!knownField && baseId && !HOME_FIELD_IDS.has(id))) {
    throw ctx.fail(400, '사용할 수 없는 항목 식별자입니다', 'id');
  }
  const label = requireText(ctx, input.label, '항목명', 60, 'label');
  const type = ctx.clean(input.type, 24).toLowerCase();
  if (!FIELD_TYPES.has(type)) throw ctx.fail(400, '지원하지 않는 항목 형식입니다', 'type');
  if (['name', 'phone'].includes(id) && type !== 'text') {
    throw ctx.fail(400, '이름과 연락처는 짧은 답변 형식을 유지하세요', 'type');
  }
  const choices = options(input.options);
  if (type === 'select' && (choices.length < 2 || choices.length > 30 || new Set(choices).size !== choices.length)) {
    throw ctx.fail(400, '선택지는 중복 없이 두 개 이상 입력하세요', 'options');
  }
  if (choices.some((item) => item.length > 200)) throw ctx.fail(400, '선택지 길이를 확인하세요', 'options');
  const field = {
    id,
    label,
    type,
    required: ['name', 'phone'].includes(id) || input.required === true,
    options: type === 'select' ? choices : [],
  };
  if (input.showAtDesk !== undefined && typeof input.showAtDesk !== 'boolean') {
    throw ctx.fail(400, '입장할 때 보일지 확인하세요', 'showAtDesk');
  }
  // Items saved before this flag existed stay hidden at the desk; a client that
  // omits it on an existing item keeps the stored value.
  field.showAtDesk = input.showAtDesk !== undefined ? input.showAtDesk
    : knownField ? ctx.workspace.fields.find((item) => item.id === id).showAtDesk === true : false;
  const existing = ctx.workspace.fields.find((item) => item.id === id);
  if (['name', 'phone', 'company'].includes(id) && type !== 'text') {
    throw ctx.fail(400, '기본 항목은 짧은 답변 형식을 유지하세요', 'type');
  }
  // The roster reads this id as the person's address. Another kind of answer would be stored as their
  // address, so only an older event that already keeps it as a short answer may leave it that way.
  if (id === 'email' && type !== 'email' && !(type === 'text' && existing?.type === 'text')) {
    throw ctx.fail(400, '이메일 항목은 이메일 형식을 유지하세요', 'type');
  }
  if (input.protectExistingAnswers === true) {
    // Answers outlive their item: a deleted-and-re-added id is held to the type the answers were given in.
    const used = ctx.workspace.participants.map((person) => person && person.answers && person.answers[id])
      .filter((value) => value !== undefined && value !== null && value !== '');
    const published = (Array.isArray(ctx.workspace.publishedFields) ? ctx.workspace.publishedFields : []).find((item) => item && item.id === id);
    const priorType = existing ? existing.type : published ? published.type
      : used.some((value) => typeof value === 'boolean') ? 'checkbox' : used.length ? 'text' : null;
    const sameKind = (a, b) => (a === 'checkbox') === (b === 'checkbox');
    if (used.length && priorType && (existing ? existing.type !== type : !sameKind(priorType, type))) {
      throw ctx.fail(409, '기존 답변이 있어 형식을 바꿀 수 없습니다. 새 항목을 추가하세요', 'type');
    }
    if (type === 'select' && used.some((value) => !choices.includes(value))) {
      throw ctx.fail(409, '기존 답변에 사용된 선택지는 제거할 수 없습니다. 새 항목을 추가하세요', 'options');
    }
  }
  // Hiding (or showing) a field at the desk is not attendee-facing, so it
  // takes effect on the published copy without a re-publish that would reopen
  // registration.
  if (input.showAtDesk !== undefined && Array.isArray(ctx.workspace.publishedFields)) {
    const live = ctx.workspace.publishedFields.find((item) => item && item.id === id);
    if (live) live.showAtDesk = field.showAtDesk;
  }
  if (existing) Object.assign(existing, field);
  else ctx.workspace.fields.push(field);
  ctx.workspace.formVersion = (Number(ctx.workspace.formVersion) || 0) + 1;
  return { body: { field } };
}

function moveField(ctx, input) {
  guardFormVersion(ctx, input);
  const id = ctx.clean(input.id, 100);
  const delta = Number(input.delta);
  const fields = ctx.workspace.fields;
  const from = fields.findIndex((field) => field.id === id);
  const to = from + delta;
  if (!Number.isInteger(delta) || Math.abs(delta) !== 1 || from < 0 || to < 0 || to >= fields.length) {
    throw ctx.fail(400, '항목을 이동할 수 없습니다');
  }
  [fields[from], fields[to]] = [fields[to], fields[from]];
  ctx.workspace.formVersion = (Number(ctx.workspace.formVersion) || 0) + 1;
  return { body: { fields } };
}

function deleteField(ctx, input) {
  guardFormVersion(ctx, input);
  const id = ctx.clean(input.id, 100);
  if (['name', 'phone'].includes(id)) throw ctx.fail(400, '이름과 연락처는 삭제할 수 없습니다');
  const index = ctx.workspace.fields.findIndex((field) => field.id === id);
  if (index < 0) throw ctx.fail(404, '등록 항목을 찾을 수 없습니다');
  ctx.workspace.fields.splice(index, 1);
  ctx.workspace.formVersion = (Number(ctx.workspace.formVersion) || 0) + 1;
  return { body: { fields: ctx.workspace.fields } };
}

function publishForm(ctx, input) {
  guardFormVersion(ctx, input);
  const reviewedFormVersion = Number(ctx.workspace.formVersion) || 0;
  const reviewedPublishedVersion = Number(ctx.workspace.publishedVersion) || 0;
  const reviewedConsentVersion = Number(ctx.workspace.consentVersion) || 1;
  const reviewedConsentText = ctx.clean(ctx.workspace.consentText, 3000);
  if (input.expectedConsentVersion !== undefined &&
      (!Number.isSafeInteger(input.expectedConsentVersion) || input.expectedConsentVersion !== reviewedConsentVersion)) {
    throw ctx.fail(409, '동의 안내가 변경되었습니다. 최신 내용을 확인한 뒤 다시 게시하세요', 'expectedConsentVersion');
  }
  if (input.expectedConsentText !== undefined &&
      (typeof input.expectedConsentText !== 'string' || ctx.clean(input.expectedConsentText, 3000) !== reviewedConsentText)) {
    throw ctx.fail(409, '동의 안내가 변경되었습니다. 최신 내용을 확인한 뒤 다시 게시하세요', 'expectedConsentText');
  }
  if (['ENDED', 'ARCHIVED'].includes(ctx.event.stage)) throw ctx.fail(409, '종료된 행사에서는 접수를 열 수 없습니다');
  if (!ctx.workspace.fields.some((field) => field.id === 'name') ||
    !ctx.workspace.fields.some((field) => field.id === 'phone')) {
    throw ctx.fail(409, '이름과 연락처 항목을 구성하세요');
  }
  let consentChanged = false;
  if (input.consentText !== undefined) {
    const consentText = requireText(ctx, input.consentText, '동의 안내', 3000, 'consentText');
    if (consentText !== reviewedConsentText) {
      consentChanged = true;
      ctx.workspace.consentText = consentText;
      if (reviewedConsentVersion >= Number.MAX_SAFE_INTEGER) throw ctx.fail(409, '동의 버전을 갱신할 수 없습니다. 운영자에게 문의하세요');
      ctx.workspace.consentVersion = reviewedConsentVersion + 1;
      // Consent is part of the public application, even though its own
      // audit version is independent of the editable field list. A browser
      // that saw the previous notice must not submit against the new one.
      // This also protects existing clients that only send formVersion.
      const draftVersion = Number(ctx.workspace.formVersion);
      const publishedVersion = Number(ctx.workspace.publishedVersion);
      const currentVersion = Math.max(
        Number.isSafeInteger(draftVersion) && draftVersion >= 0 ? draftVersion : 0,
        Number.isSafeInteger(publishedVersion) && publishedVersion >= 0 ? publishedVersion : 0,
      );
      if (currentVersion >= Number.MAX_SAFE_INTEGER) throw ctx.fail(409, '양식 버전을 갱신할 수 없습니다. 운영자에게 문의하세요');
      ctx.workspace.formVersion = currentVersion + 1;
    }
  }
  ctx.workspace.publishedFields = structuredClone(ctx.workspace.fields);
  ctx.workspace.publishedVersion = Number(ctx.workspace.formVersion) || 1;
  ctx.workspace.registrationOpen = true;
  // Preserve the exact publicly visible notice under the same event lock as
  // publication; do not backfill historical participants or invent text.
  ensureConsentNotice(ctx.workspace, ctx.now);
  return { body: { publishedVersion: ctx.workspace.publishedVersion,
    reviewedFormVersion, reviewedPublishedVersion, reviewedConsentVersion, reviewedConsentText,
    consentVersion: Number(ctx.workspace.consentVersion) || 1,
    consentText: ctx.clean(ctx.workspace.consentText, 3000), consentChanged } };
}

// The contact line attendees see next to "ask the organizer". Free text, at
// most 200 characters, and clearable. It never touches consentText: the
// consent version history only changes through form.publish.
const PARTICIPANT_CONTACT_MAX = 200;
function saveParticipantContact(ctx, input) {
  if (input.participantContact !== undefined && typeof input.participantContact !== 'string') {
    throw ctx.fail(400, '참가자 문의처를 확인하세요', 'participantContact');
  }
  const value = String(input.participantContact ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (value.length > PARTICIPANT_CONTACT_MAX) {
    throw ctx.fail(400, `참가자 문의처는 ${PARTICIPANT_CONTACT_MAX}자 이내로 입력하세요`, 'participantContact');
  }
  ctx.workspace.participantContact = value;
  return { body: { participantContact: value } };
}

function saveGroup(ctx, input) {
  const name = requireText(ctx, input.name, '그룹명', 40, 'name');
  if (ctx.workspace.groups.includes(name)) throw ctx.fail(409, '이미 등록된 그룹명입니다');
  ctx.workspace.groups.push(name);
  return { status: 201, body: { group: name } };
}

function assignGroup(ctx, input) {
  const group = ctx.clean(input.group, 40);
  const ids = Array.isArray(input.ids) ? input.ids.map((id) => ctx.clean(id, 120)) : [];
  if (!ctx.workspace.groups.includes(group)) throw ctx.fail(400, '그룹을 선택하세요', 'group');
  if (!ids.length || ids.length > 1000 || ids.some((id) => !id) || new Set(ids).size !== ids.length) {
    throw ctx.fail(400, '참가자를 선택하세요', 'ids');
  }
  const participants = ids.map((id) => {
    const person = ctx.workspace.participants.find((item) => item.id === id);
    if (!person) throw ctx.fail(404, '선택한 참가자를 찾을 수 없습니다');
    return person;
  });
  // Compare the values the operator reviewed, not the workspace revision:
  // unrelated check-ins and edits must not block this assignment. Older
  // callers may omit the guard. Receipt replay happens before this handler.
  if (input.expectedGroups !== undefined) {
    if (!Array.isArray(input.expectedGroups) || input.expectedGroups.length !== ids.length ||
        input.expectedGroups.some((row) => !row || typeof row !== 'object' || Array.isArray(row) ||
          typeof row.id !== 'string' || typeof row.group !== 'string')) {
      throw ctx.fail(400, '확인한 참가자 그룹을 다시 확인하세요', 'expectedGroups');
    }
    const expected = new Map(input.expectedGroups.map((row) => [row.id, row.group]));
    if (expected.size !== ids.length || ids.some((id) => !expected.has(id))) {
      throw ctx.fail(400, '확인한 참가자 그룹을 다시 확인하세요', 'expectedGroups');
    }
    if (participants.some((person) => expected.get(person.id) !== (ctx.clean(person.group, 80) || '일반'))) {
      throw ctx.fail(409, '참가자의 그룹이 변경되었습니다. 최신 명단을 확인하세요.', 'expectedGroups', 'PARTICIPANT_GROUP_CHANGED');
    }
  }
  participants.forEach((person) => { person.group = group; });
  return { body: { participantIds: ids, group } };
}

async function saveNotice(ctx, input) {
  const id = ctx.clean(input.id || ctx.makeId('notice'), 120);
  const body = requireText(ctx, input.body, '공지 내용', 3000, 'body');
  // Images in the body must be this event's uploaded pictures; a bare
  // reference to anything else never reaches attendees.
  const imageIds = bodyImageIds(body);
  if (imageIds.length > MAX_BODY_IMAGES) throw ctx.fail(400, `공지 이미지는 ${MAX_BODY_IMAGES}장까지 넣을 수 있습니다`, 'body');
  for (const fileId of imageIds) {
    await ctx.resolveFile({ fileId }, { eventId: ctx.event.id, contentTypes: ['image/png', 'image/jpeg', 'image/webp'], maxBytes: 600000 });
  }
  const color = parseNoticeColor(input.color);
  const textColor = parseNoticeColor(input.textColor);
  if (color === false) throw ctx.fail(400, '공지 배경색을 확인하세요', 'color');
  if (textColor === false) throw ctx.fail(400, '공지 글자색을 확인하세요', 'textColor');
  if (color && textColor && contrastRatio(color, textColor) < MIN_CONTRAST) {
    throw ctx.fail(400, '글자색과 배경색이 비슷해 읽기 어렵습니다. 더 다른 색을 고르세요', 'textColor');
  }
  const notice = {
    id,
    title: requireText(ctx, input.title, '공지 제목', 100, 'title'),
    body,
    published: input.published === true,
    pinned: input.pinned === true,
    color,
    textColor,
    at: ctx.now,
  };
  const old = ctx.workspace.notices.find((item) => item.id === id);
  const wasHidden = Boolean(old) && old.published !== true;
  const saved = saveContent(ctx, 'notice', input, old, notice);
  if (!old) ctx.workspace.notices.unshift(saved);
  else if (wasHidden && saved.published === true) noticeComesOut(ctx, saved);
  if (saved.published !== true) dropNotice(ctx.workspace, id, ctx.now);
  return { status: old ? 200 : 201, body: { notice: saved } };
}

function deleteNotice(ctx, input) {
  const index = ctx.workspace.notices.findIndex((item) => item.id === ctx.clean(input.id, 120));
  if (index < 0) throw ctx.fail(404, '공지를 찾을 수 없습니다');
  const [notice] = ctx.workspace.notices.splice(index, 1);
  dropNotice(ctx.workspace, notice.id, ctx.now);
  // 삭제 요청에는 id 만 있어 활동 기록이 어떤 공지인지 남기지 못했다. 지운 항목의 제목을 기록 상세로 넘긴다.
  return { body: { ok: true }, auditDetail: notice.title };
}

async function saveProgram(ctx, input) {
  const id = ctx.clean(input.id || ctx.makeId('session'), 120);
  const old = ctx.workspace.program.find((item) => item.id === id);
  const title = requireText(ctx, input.title, '프로그램명', 100, 'title');
  const eventDate = ctx.clean(input.date || ctx.event.date, 10);
  const start = requireText(ctx, input.start, '시작 시간', 5, 'start');
  const end = requireText(ctx, input.end, '종료 시간', 5, 'end');
  if (!isCalendarDate(eventDate) || !time(start) || !time(end) || start >= end) {
    throw ctx.fail(400, '일정 날짜와 종료 시간을 확인하세요');
  }
  let attachment = old ? (input.mode === 'draft' ? contentDraft('program', old).attachment : old.attachment) || null : null;
  if (Object.hasOwn(input, 'attachment')) {
    attachment = input.attachment === null ? null : await ctx.resolveFile(input.attachment, {
      eventId: ctx.event.id,
      contentTypes: ['application/pdf'],
      maxBytes: 600000,
    });
  }
  // 일정 이미지: 타임테이블·안내도와 같은 규칙(png/jpeg 500KB 미만, 설명 필수).
  // 키가 없으면 기존 이미지를 그대로 두고, null이면 제거한다.
  let image = old ? (input.mode === 'draft' ? contentDraft('program', old).image : old.image) || null : null;
  if (Object.hasOwn(input, 'image')) {
    if (input.image === null) image = null;
    else {
      const value = input.image;
      if (!value || typeof value !== 'object' || Array.isArray(value) ||
          typeof value.alt !== 'string' || !value.alt.trim() || value.alt.length > 240) {
        throw ctx.fail(400, '일정 이미지에 대한 설명을 입력하세요', 'imageAlt');
      }
      const ref = await ctx.resolveFile({ fileId: value.fileId }, {
        eventId: ctx.event.id, contentTypes: ['image/png', 'image/jpeg'], maxBytes: 499999, operatorOnly: true,
      });
      image = { ...ref, alt: value.alt.trim() };
    }
  }
  const program = {
    id,
    title,
    date: eventDate,
    start,
    end,
    place: ctx.clean(input.place, 160),
    description: ctx.clean(input.description, 4000),
    published: input.published === true,
    attachment,
    image,
  };
  const saved = saveContent(ctx, 'program', input, old, program);
  if (!old) ctx.workspace.program.push(saved);
  ctx.workspace.program.sort((left, right) => (left.date + left.start).localeCompare(right.date + right.start));
  return { status: old ? 200 : 201, body: { program: saved } };
}

function deleteProgram(ctx, input) {
  const index = ctx.workspace.program.findIndex((item) => item.id === ctx.clean(input.id, 120));
  if (index < 0) throw ctx.fail(404, '프로그램을 찾을 수 없습니다');
  const [program] = ctx.workspace.program.splice(index, 1);
  return { body: { ok: true }, auditDetail: program.title };
}

// The event-wide timetable picture for the attendee 프로그램 page. Unlike
// programs and the venue it has no draft/publish revision: saving is the
// publication (the page-level showPrograms switch still hides it). Same image
// rules as the venue map: png/jpeg under 500KB, required alt, stale guard.
async function saveTimetable(ctx, input) {
  const current = ctx.workspace.timetable && typeof ctx.workspace.timetable === 'object' && !Array.isArray(ctx.workspace.timetable)
    ? ctx.workspace.timetable : null;
  const expected = input.expected;
  if (!expected || typeof expected !== 'object' || Array.isArray(expected) ||
      typeof expected.fileId !== 'string' || typeof expected.alt !== 'string') {
    throw ctx.fail(400, '이전 시간표 사진 상태를 확인하세요', 'expected');
  }
  const currentFile = current && current.image && typeof current.image.fileId === 'string' ? current.image.fileId : '';
  const currentAlt = current && typeof current.alt === 'string' ? current.alt : '';
  if (currentFile !== expected.fileId || currentAlt !== expected.alt) {
    throw ctx.fail(409, '다른 운영자가 시간표 사진을 바꿨습니다. 최신 내용을 확인한 뒤 다시 저장하세요', 'expected');
  }
  if (!Object.hasOwn(input, 'timetable')) throw ctx.fail(400, '시간표 사진을 확인하세요', 'timetable');
  if (input.timetable === null) {
    delete ctx.workspace.timetable;
    return { body: { timetable: null }, auditDetail: '시간표 사진 지움' };
  }
  const value = input.timetable;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      typeof value.alt !== 'string' || !value.alt.trim() || value.alt.length > 240) {
    throw ctx.fail(400, '시간표 사진에 대한 설명을 입력하세요', 'timetableAlt');
  }
  const image = await ctx.resolveFile(value.image, {
    eventId: ctx.event.id, contentTypes: ['image/png', 'image/jpeg'], maxBytes: 499999,
  });
  ctx.workspace.timetable = { image, alt: value.alt.trim() };
  return { body: { timetable: ctx.workspace.timetable }, auditDetail: image.name || '시간표 사진' };
}

async function saveVenue(ctx, input) {
  if (!ctx.event.features.includes('venue')) throw ctx.fail(409, '이 행사에서는 쓰지 않는 기능입니다');
  // Omission by an older client preserves the existing map. Removing it is
  // an explicit null; any replacement must belong to this event.
  let map = (input.mode === 'draft' ? contentDraft('venue', ctx.workspace.venue).map : ctx.workspace.venue?.map) || null;
  if (Object.hasOwn(input, 'map')) {
    if (Object.hasOwn(input, 'expectedMap')) {
      const expected = input.expectedMap;
      if (!expected || typeof expected !== 'object' || Array.isArray(expected) ||
          typeof expected.fileId !== 'string' || typeof expected.alt !== 'string') {
        throw ctx.fail(400, '이전 안내도 상태를 확인하세요', 'map');
      }
      const currentFile = map && map.image && typeof map.image.fileId === 'string' ? map.image.fileId : '';
      const currentAlt = map && typeof map.alt === 'string' ? map.alt : '';
      if (currentFile !== expected.fileId || currentAlt !== expected.alt) {
        throw ctx.fail(409, '다른 운영자가 안내도를 변경했습니다. 최신 내용을 확인한 뒤 다시 저장하세요', 'map');
      }
    }
    if (input.map === null) map = null;
    else {
      if (!input.map || typeof input.map !== 'object' || Array.isArray(input.map) ||
          typeof input.map.alt !== 'string' || !input.map.alt.trim() || input.map.alt.length > 240) {
        throw ctx.fail(400, '안내도에 대한 설명을 입력하세요', 'mapAlt');
      }
      const image = await ctx.resolveFile(input.map.image, {
        eventId: ctx.event.id, contentTypes: ['image/png', 'image/jpeg'], maxBytes: 499999,
      });
      map = { image, alt: input.map.alt.trim() };
    }
  }
  const venue = {
    name: ctx.clean(input.name, 100),
    address: ctx.clean(input.address, 200),
    directions: ctx.clean(input.directions, 400),
    contact: ctx.clean(input.contact, 120),
    description: ctx.clean(input.description, 400),
    ...(map ? { map } : {}),
  };
  ctx.workspace.venue = saveContent(ctx, 'venue', input, ctx.workspace.venue, venue);
  return { body: { venue: ctx.workspace.venue } };
}

async function saveBranding(ctx, input) {
  const tagline = requireText(ctx, input.tagline, '행사 소개', 160, 'tagline');
  const branding = { ...ctx.workspace.branding, tagline };
  for (const key of ['logo', 'keyvisual']) {
    if (!Object.hasOwn(input, key)) continue;
    branding[key] = input[key] === null ? null : await ctx.resolveFile(input[key], {
      eventId: ctx.event.id,
      contentTypes: ['image/png', 'image/jpeg', 'image/webp'],
      maxBytes: 600000,
    });
  }
  ctx.workspace.branding = branding;
  return { body: { branding } };
}

function pageDefaults(workspace) {
  return {
    accent: '#E76D26',
    intro: enteredTagline(workspace.branding),
    showAnnouncements: true,
    showSchedule: true,
    showVenue: true,
    showPrograms: true,
    logo: workspace.branding.logo || null,
    keyvisual: workspace.branding.keyvisual || null,
  };
}

// 행사 소개 may be left empty: the attendee page then shows none.
function pageIntro(ctx, value) {
  if (typeof value !== 'string') throw ctx.fail(400, '행사 소개를 확인하세요', 'intro');
  return ctx.clean(value, 160);
}

function pageState(workspace) {
  const defaults = pageDefaults(workspace);
  const source = ctxObject(workspace.pageExperience);
  const draftSource = ctxObject(source.draft);
  const publishedSource = ctxObject(source.published);
  const draft = { ...defaults, ...draftSource };
  const published = { ...defaults, ...publishedSource };
  // homeStyle merges field-by-field over the single backend default so
  // legacy or partially stored styles keep working; malformed stored JSON
  // degrades to the default safe allowlist instead of failing the read.
  draft.homeStyle = normalizeHomeStyle(draftSource.homeStyle);
  published.homeStyle = normalizeHomeStyle(publishedSource.homeStyle);
  draft.homeMenus = normalizeHomeMenus(draftSource.homeMenus);
  published.homeMenus = normalizeHomeMenus(publishedSource.homeMenus);
  const draftVersion = Number.isSafeInteger(source.draftVersion) && source.draftVersion >= 0
    ? source.draftVersion
    : 0;
  return { ...source, draft, published, publishedAt: source.publishedAt || null, draftVersion };
}

function checkDraftVersion(ctx, input, current) {
  const expected = input.expectedDraftVersion;
  if (expected === undefined || expected === null) return;
  if (expected !== current) {
    throw ctx.fail(409, '그사이 초안이 바뀌었습니다. 바뀐 내용을 보고 다시 저장하세요', 'expectedDraftVersion');
  }
}

function ctxObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

async function saveAttendeePage(ctx, input) {
  const current = pageState(ctx.workspace);
  checkDraftVersion(ctx, input, current.draftVersion);
  const draft = {
    ...current.draft,
    accent: /^#[0-9a-f]{6}$/i.test(String(input.accent || '')) ? String(input.accent).toUpperCase() : current.draft.accent,
    intro: pageIntro(ctx, input.intro),
    showAnnouncements: input.showAnnouncements === true,
    showSchedule: input.showSchedule === true,
    showVenue: input.showVenue === true,
    showPrograms: input.showPrograms === true,
  };
  for (const [key, clearKey] of [['logo', 'clearLogo'], ['keyvisual', 'clearKeyvisual']]) {
    if (input[clearKey] === true) draft[key] = null;
    else if (Object.hasOwn(input, key)) {
      draft[key] = input[key] === null ? null : await ctx.resolveFile(input[key], {
        eventId: ctx.event.id,
        contentTypes: ['image/png', 'image/jpeg', 'image/webp'],
        maxBytes: 600000,
      });
    }
  }
  // homeStyle is the only partially updatable section: omitting it preserves
  // the stored style, an explicit null resets the whole style to defaults
  // (documented return contract), and a supplied object merges its known
  // fields over the stored style without resetting unrelated fields.
  // Unknown keys are ignored by allowlist.
  if (Object.hasOwn(input, 'homeStyle')) {
    draft.homeStyle = input.homeStyle === null
      ? defaultHomeStyle()
      : validateHomeStyleUpdate(input.homeStyle, current.draft.homeStyle, ctx.fail);
  } else {
    draft.homeStyle = current.draft.homeStyle;
  }
  draft.homeMenus = Object.hasOwn(input, 'homeMenus')
    ? validateHomeMenus(input.homeMenus, ctx.fail)
    : current.draft.homeMenus;
  // 홈에 표시할 내용(homeMenus.blocks): a client that sends homeMenus without it keeps the stored blocks.
  if (Object.hasOwn(input, 'homeMenus') && input.homeMenus && typeof input.homeMenus === 'object' && !Object.hasOwn(input.homeMenus, 'blocks')) {
    draft.homeMenus = { ...draft.homeMenus, blocks: current.draft.homeMenus.blocks };
  }
  // 메뉴 칸 순서(homeMenus.tiles)도 같다: 보내지 않은 화면은 저장된 순서를 그대로 둔다.
  if (Object.hasOwn(input, 'homeMenus') && input.homeMenus && typeof input.homeMenus === 'object' && !Object.hasOwn(input.homeMenus, 'tiles') && current.draft.homeMenus.tiles) {
    draft.homeMenus = { ...draft.homeMenus, tiles: current.draft.homeMenus.tiles };
  }
  const draftVersion = current.draftVersion + 1;
  ctx.workspace.pageExperience = { ...current, draft, draftVersion };
  return { body: { draft, draftVersion } };
}

function publishAttendeePage(ctx, input = {}) {
  const state = pageState(ctx.workspace);
  checkDraftVersion(ctx, input, state.draftVersion);
  const draft = { ...state.draft };
  draft.intro = pageIntro(ctx, draft.intro);
  if (!/^#[0-9a-f]{6}$/i.test(String(draft.accent || ''))) throw ctx.fail(400, '강조색을 확인하세요', 'accent');
  // A malformed stored draft style is rejected here rather than silently
  // published; legacy drafts without a style publish with defaults.
  draft.homeStyle = assertPublishableHomeStyle(
    ctxObject(ctxObject(ctx.workspace.pageExperience).draft).homeStyle,
    ctx.fail
  );
  draft.homeMenus = normalizeHomeMenus(draft.homeMenus);
  ctx.workspace.pageExperience = {
    ...state,
    draft,
    published: structuredClone(draft),
    publishedAt: ctx.now,
    publishedVersion: state.draftVersion,
  };
  ctx.workspace.branding = {
    ...ctx.workspace.branding,
    tagline: draft.intro,
    logo: draft.logo || null,
    keyvisual: draft.keyvisual || null,
  };
  return { body: { published: draft, publishedVersion: state.draftVersion, draftVersion: state.draftVersion } };
}

// The operator reviewed whether this page is publicly reachable and where.
// Check that exact context under the same event lock as publication. Older
// clients keep their original command; new clients fail closed on old servers.
function publishReviewedAttendeePage(ctx, input = {}) {
  const expected = input.expectedDestinations;
  if (!Number.isSafeInteger(input.expectedDraftVersion) || input.expectedDraftVersion < 0) {
    throw ctx.fail(400, '검토한 초안 버전을 확인하세요', 'expectedDraftVersion');
  }
  if (!expected || typeof expected !== 'object' || Array.isArray(expected) ||
      Object.keys(expected).length !== 2 || typeof expected.slug !== 'string' || !expected.slug || expected.slug.length > 120 ||
      typeof expected.public !== 'boolean') {
    throw ctx.fail(400, '검토한 게시 위치를 확인하세요', 'expectedDestinations');
  }
  const stage = String(ctx.event.stage || '').toUpperCase();
  if (!STAGES.includes(stage)) throw ctx.fail(409, '행사 공개 상태를 확인할 수 없습니다. 최신 상태를 확인하세요.', 'expectedDestinations', 'PAGE_PUBLICATION_CONTEXT_CHANGED');
  const current = { slug: ctx.event.slug, public: ['READY', 'LIVE', 'ENDED'].includes(stage) };
  if (expected.slug !== current.slug || expected.public !== current.public) {
    throw ctx.fail(409, '행사 공개 상태 또는 주소가 변경되었습니다. 최신 상태를 확인하고 다시 검토하세요.', 'expectedDestinations', 'PAGE_PUBLICATION_CONTEXT_CHANGED');
  }
  const result = publishAttendeePage(ctx, input);
  result.body.reviewedDestinations = current;
  return result;
}

async function apply(ctx) {
  const input = ctx.input;
  switch (ctx.command) {
    case 'event.update':
    case 'event.basics.save': return updateEvent(ctx, input);
    case 'event.features': return updateFeatures(ctx, input);
    case 'event.stage':
      await transitionStage(ctx, input.stage);
      return { eventChanged: true, body: { event: { id: ctx.event.id, stage: ctx.event.stage } } };
    case 'contact.save': return saveParticipantContact(ctx, input);
    case 'field.save': return saveField(ctx, input);
    case 'field.move': return moveField(ctx, input);
    case 'field.delete': return deleteField(ctx, input);
    case 'form.publish': return publishForm(ctx, input);
    case 'form.close':
      ctx.workspace.registrationOpen = false;
      return { body: { registrationOpen: false } };
    case 'group.save': return saveGroup(ctx, input);
    case 'group.assign': return assignGroup(ctx, input);
    case 'notice.publish': return publishContent(ctx, 'notice', input);
    case 'notice.publish-reviewed': return publishReviewedContent(ctx, 'notice', input);
    case 'notice.save': return saveNotice(ctx, input);
    case 'notice.delete': return deleteNotice(ctx, input);
    case 'program.publish': return publishContent(ctx, 'program', input);
    case 'program.publish-reviewed': return publishReviewedContent(ctx, 'program', input);
    case 'program.save': return saveProgram(ctx, input);
    case 'program.delete': return deleteProgram(ctx, input);
    case 'venue.publish': return publishContent(ctx, 'venue', input);
    case 'venue.publish-reviewed': return publishReviewedContent(ctx, 'venue', input);
    case 'timetable.save': return saveTimetable(ctx, input);
    case 'venue.save': return saveVenue(ctx, input);
    case 'branding.save': return saveBranding(ctx, input);
    case 'attendee.page.save': return saveAttendeePage(ctx, input);
    case 'attendee.page.publish': return publishAttendeePage(ctx, input);
    case 'attendee.page.publish-reviewed': return publishReviewedAttendeePage(ctx, input);
    default: throw ctx.fail(400, '지원하지 않는 준비 작업입니다', 'command');
  }
}

module.exports = { COMMANDS, apply, followProgramDates };
