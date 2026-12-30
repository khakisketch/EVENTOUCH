'use strict';

// Kakao review of an alimtalk template written in the product.
//
// The two commands only record the operator's intent in the event workspace. The supplier is called after that
// transaction commits (server/commands/domain.js), and the answer is stored in a second short transaction. The
// supplier's template id stays in template.review until Kakao approves it: template.solapiTemplateId keeps meaning
// "approved", which is what every send path already checks.

const crypto = require('node:crypto');
const { LEGACY_ORG_ID } = require('./tenancy');
const { supplierButtons } = require('./alimtalk-buttons');

// Kakao's own category codes (GET /kakao/v2/templates/categories). Only the ones an event notice can belong to.
const CATEGORIES = new Map([
  ['004001', '이용안내/공지'],
  ['004002', '신청접수'],
  ['003001', '예약완료/예약내역'],
  ['004008', '리마인드'],
  ['004004', '이용도구(입장권)'],
  ['004006', '피드백 요청'],
]);
const DEFAULT_CATEGORY = '004001';
const BODY_MAX = 1000;
const CHECK_INTERVAL_MS = 2 * 60 * 1000;

// States that hold the wording still: what Kakao reads must stay what the product will send.
const LOCKED = new Set(['REQUESTING', 'UNCONFIRMED', 'INSPECTING', 'APPROVED']);

function category(value) {
  return CATEGORIES.has(value) ? value : DEFAULT_CATEGORY;
}

function supplierText(body) {
  return String(body).replace(/\{\{([^{}]*)\}\}/g, '#{$1}');
}

// What Kakao reads: the text, the buttons and the kind of notice.
function sameWording(left, right) {
  return left.body === right.body && category(left.category) === category(right.category) &&
    JSON.stringify(supplierButtons(left.buttons)) === JSON.stringify(supplierButtons(right.buttons));
}

// Kakao approves wording for one KakaoTalk channel (channelMark in messaging-solapi.js). With another channel connected
// that approval is worth nothing, so the template is asked for again there (2026-12-30: it stayed 「승인됨」 and every
// send was refused). A record without the mark is from before it was kept; changing the connection marks those first.
function channelMoved(record, channel) {
  return Boolean(record?.kakaoChannel && channel && record.kakaoChannel !== channel);
}

/** The template as the connected channel knows it. */
function forChannel(template, channel) {
  return channelMoved(template, channel) ? { ...template, solapiTemplateId: null, review: { status: 'CHANNEL_CHANGED', reason: null } } : template;
}

/** Before a stored template is written or asked for: what another channel approved, refused or still reads is dropped. */
function settleChannel(template, channel) {
  if (!channelMoved(template, channel)) return;
  Object.assign(template, { solapiTemplateId: null, review: null });
  delete template.kakaoChannel;
}

// The same wording gets the same name at the supplier, so the copies of a template in several events are registered once,
// and a changed copy is never mistaken for the one that was approved.
function supplierNameOf(template) {
  const wording = JSON.stringify([supplierText(template.body), category(template.category), supplierButtons(template.buttons)]);
  return `${template.name.slice(0, 33)} ${template.id.slice(-12)} ${crypto.createHash('sha256').update(wording).digest('hex').slice(0, 6)}`;
}

function findTemplate(ctx, input) {
  const templates = Array.isArray(ctx.workspace.templates) ? ctx.workspace.templates : [];
  const template = templates.find((item) => item && item.id === ctx.clean(input.id, 120));
  if (!template) throw ctx.fail(404, '템플릿을 찾을 수 없습니다', 'id');
  if (template.deleted === true) throw ctx.fail(409, '지운 템플릿입니다', 'id');
  if (template.archived === true) throw ctx.fail(409, '꺼 둔 템플릿은 켠 뒤 진행하세요', 'id');
  if (template.channel !== 'ALIMTALK') throw ctx.fail(400, '알림톡 템플릿만 승인을 요청할 수 있습니다', 'channel');
  if (!ctx.messaging.alimtalkReady) throw ctx.fail(409, '알림톡 채널이 연결되지 않았습니다', 'channel');
  return template;
}

function requestReview(ctx, input) {
  const template = findTemplate(ctx, input);
  const version = Number.isSafeInteger(template.version) && template.version >= 0 ? template.version : 0;
  if (input.expectedVersion !== version) throw ctx.fail(409, '그사이 템플릿이 바뀌었습니다. 바뀐 내용을 보고 다시 눌러 주세요', 'expectedVersion');
  settleChannel(template, ctx.messaging.alimtalkChannel);
  if (template.solapiTemplateId) throw ctx.fail(409, '이미 승인된 템플릿입니다', 'id');
  const old = template.review || null;
  if (old && old.status === 'INSPECTING') throw ctx.fail(409, '이미 승인을 요청했습니다. 결과가 나오면 저절로 표시됩니다', 'id');
  require('./commands/content-results').validateTemplateVariables(ctx, template.body, { ownFields: true });
  const content = supplierText(template.body);
  if (content.length > BODY_MAX) throw ctx.fail(400, '알림톡은 1,000자까지 쓸 수 있습니다', 'body');
  template.version = version + 1;
  if (ctx.messaging.alimtalkChannel) template.kakaoChannel = ctx.messaging.alimtalkChannel;
  template.review = {
    // Pinned on the first request. It carries the template's own id, so a request whose answer was lost finds the
    // supplier's copy again instead of registering a second one.
    supplierName: old?.supplierName || supplierNameOf(template),
    supplierTemplateId: old?.supplierTemplateId || null,
    requestId: ctx.commandId,
    status: 'REQUESTING',
    requestedAt: ctx.now,
    checkedAt: null,
    reason: null,
  };
  return { body: { template: structuredClone(template) }, templateReview: { templateId: template.id, submit: true } };
}

function checkReview(ctx, input) {
  const template = findTemplate(ctx, input);
  if (!template.review?.supplierName) throw ctx.fail(409, '승인을 요청한 템플릿이 아닙니다', 'id');
  return { body: { template: structuredClone(template) }, templateReview: { templateId: template.id, submit: false } };
}

function supplierState(found) {
  const status = String(found.status || '').toUpperCase();
  const comments = Array.isArray(found.comments) ? found.comments : [];
  const latest = comments
    .filter((item) => item && typeof item.content === 'string' && item.content.trim())
    .sort((a, b) => (Date.parse(b.dateCreated) || 0) - (Date.parse(a.dateCreated) || 0))[0];
  const known = { INSPECTING: null, APPROVED: null,
    REJECTED: latest ? latest.content.trim().slice(0, 1000) : null };
  if (Object.hasOwn(known, status)) return { status, supplierTemplateId: found.templateId, reason: known[status] };
  // PENDING at the supplier means registered but not under review. Any other value is not understood, so it
  // must not unlock the wording.
  return status === 'PENDING'
    ? { status: 'FAILED', supplierTemplateId: found.templateId, reason: '승인 요청이 접수되지 않았습니다. 다시 요청하세요.' }
    : { status: 'UNCONFIRMED', supplierTemplateId: found.templateId, reason: '카카오 접수 결과를 확인하지 못했습니다. 승인 확인을 눌러 주세요.' };
}

function failedState(result) {
  // A definite refusal can be corrected and sent again. Anything else (timeout, 5xx, rate limit) may have been
  // accepted, so it says so and the next request looks the template up by name first.
  const definite = result.reason === 'PROVIDER_REJECTED' && result.status >= 400 && result.status < 500;
  const detail = result.payload?.errorMessage || result.error || '';
  return definite
    ? { status: 'FAILED', reason: String(detail).slice(0, 1000) }
    : { status: 'UNCONFIRMED', reason: '카카오 접수 결과를 확인하지 못했습니다. 승인 확인을 눌러 주세요.' };
}

async function submitToSupplier(provider, template) {
  const review = template.review;
  const body = {
    name: review.supplierName, content: supplierText(template.body), categoryCode: category(template.category),
    messageType: 'BA', emphasizeType: 'NONE',
  };
  const existing = await provider.findTemplate({ templateId: review.supplierTemplateId, name: review.supplierName });
  if (!existing.ok) return failedState(existing);
  let found = existing.template;
  // Already under review or approved: an earlier answer was lost. The wording was locked meanwhile, so it is the same text.
  if (found && ['INSPECTING', 'APPROVED'].includes(String(found.status).toUpperCase())) return supplierState(found);
  const buttons = supplierButtons(template.buttons);
  // An update always names the buttons, so one removed here is removed from the registered template too.
  const written = found ? await provider.updateTemplate(found.templateId, { ...body, buttons })
    : await provider.createTemplate({ ...body, ...(buttons.length ? { buttons } : {}) });
  if (!written.ok) return { ...failedState(written), ...(found ? { supplierTemplateId: found.templateId } : {}) };
  const templateId = found?.templateId || written.payload?.templateId;
  if (!templateId) return { status: 'UNCONFIRMED', reason: '카카오 접수 결과를 확인하지 못했습니다. 승인 확인을 눌러 주세요.' };
  const inspection = await provider.requestInspection(templateId);
  if (!inspection.ok) return { ...failedState(inspection), supplierTemplateId: templateId };
  found = inspection.payload && inspection.payload.status ? inspection.payload : { status: 'INSPECTING' };
  return supplierState({ ...found, templateId });
}

async function checkSupplier(provider, template) {
  const result = await provider.findTemplate({ templateId: template.review.supplierTemplateId, name: template.review.supplierName });
  if (!result.ok) return null;
  if (!result.template) return { status: 'FAILED', reason: '카카오에 등록되지 않았습니다. 다시 요청하세요.' };
  return supplierState(result.template);
}

// What was booked with this wording on another channel goes out with the new approval instead of waiting for nothing.
function moveWaitingMessages(messages, template) {
  let moved = 0;
  for (const message of Array.isArray(messages) ? messages : []) {
    if (message?.templateId !== template.id || !['SCHEDULED', 'NEEDS_CONNECTION'].includes(message.status) || !channelMoved(message, template.kakaoChannel) ||
        message.body !== String(template.body).trim() || JSON.stringify(supplierButtons(message.buttons)) !== JSON.stringify(supplierButtons(template.buttons))) continue;
    message.solapiTemplateId = template.solapiTemplateId;
    message.kakaoChannel = template.kakaoChannel;
    moved += 1;
  }
  return moved;
}

/** Before the connection leaves a channel: every approval and booking without a mark was made on it. */
async function markChannel(client, channel) {
  const rows = (key) => `jsonb_array_elements(CASE WHEN jsonb_typeof(w.payload->'${key}') = 'array' THEN w.payload->'${key}' ELSE '[]'::jsonb END)`;
  for (const [key, which] of [
    ['templates', `(COALESCE(t->>'solapiTemplateId', '') <> '' OR jsonb_typeof(t->'review') = 'object')`],
    ['messages', `t->>'status' IN ('SCHEDULED', 'NEEDS_CONNECTION')`],
  ]) {
    const unmarked = `(t->>'channel' = 'ALIMTALK' AND t->>'kakaoChannel' IS NULL AND ${which})`;
    await client.query(
      `UPDATE event_workspaces w SET revision = w.revision + 1, updated_at = now(), payload = jsonb_set(w.payload, '{${key}}',
              (SELECT jsonb_agg(CASE WHEN ${unmarked} THEN t || jsonb_build_object('kakaoChannel', $1::text) ELSE t END ORDER BY n)
                 FROM ${rows(key)} WITH ORDINALITY AS x(t, n)))
         FROM events e WHERE e.id = w.event_id AND e.org_id = $2 AND EXISTS (SELECT 1 FROM ${rows(key)} t WHERE ${unmarked})`,
      [channel, LEGACY_ORG_ID]
    );
  }
}

// Runs after commit. Returns the stored template, or null when nothing was recorded.
async function runTemplateReview(database, provider, { eventId, templateId, submit }) {
  if (!provider || typeof provider.findTemplate !== 'function') return null;
  const read = await database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [String(eventId)]);
  const template = (read.rows[0]?.payload?.templates || []).find((item) => item && item.id === templateId);
  if (!template?.review || template.archived === true || channelMoved(template, provider.state?.alimtalkChannel)) return null;
  const outcome = submit ? await submitToSupplier(provider, template) : await checkSupplier(provider, template);
  if (!outcome) return null;
  return database.transaction(async (client) => {
    const locked = await client.query('SELECT payload FROM event_workspaces WHERE event_id = $1 FOR UPDATE', [String(eventId)]);
    const templates = locked.rows[0]?.payload?.templates || [];
    const messages = locked.rows[0]?.payload?.messages;
    let rebooked = 0;
    const current = templates.find((item) => item && item.id === templateId);
    // A newer request, an edit or an archive happened while the supplier was answering: this answer is stale.
    if (!current?.review || current.review.requestId !== template.review.requestId || current.version !== template.version) return null;
    const changed = current.review.status !== outcome.status;
    current.review = { ...current.review, ...outcome, supplierTemplateId: outcome.supplierTemplateId || current.review.supplierTemplateId, checkedAt: new Date().toISOString() };
    if (changed && ['APPROVED', 'REJECTED'].includes(outcome.status)) current.review.decidedAt = current.review.checkedAt;
    if (outcome.status === 'APPROVED') {
      // The approved change takes the place of the wording it was made from; that one is only switched off, so past
      // campaigns and reservations keep it.
      const replaced = current.solapiTemplateId ? null : templates.find((item) => item && item.id === current.replaces && item.archived !== true);
      if (replaced) { replaced.archived = true; replaced.version = (Number.isSafeInteger(replaced.version) ? replaced.version : 0) + 1; }
      current.solapiTemplateId = current.review.supplierTemplateId;
      rebooked = moveWaitingMessages(messages, current);
    }
    if (changed) current.version += 1;
    await client.query(
      `UPDATE event_workspaces SET payload = payload || $2::jsonb,
              revision = revision + 1, updated_at = now() WHERE event_id = $1`,
      [String(eventId), JSON.stringify({ templates, ...(rebooked ? { messages } : {}) })]
    );
    return current;
  });
}

// Background check, so an approval shows up without anyone pressing the button. Reads only at the supplier.
let lastCheckedAt = 0;
async function checkPendingReviews(database, provider, { now = Date.now(), limit = 20 } = {}) {
  if (!provider?.state?.alimtalkReady || typeof provider.findTemplate !== 'function' || now - lastCheckedAt < CHECK_INTERVAL_MS) return 0;
  lastCheckedAt = now;
  const rows = await database.query(
    `SELECT e.id AS event_id, t->>'id' AS template_id
       FROM events e JOIN event_workspaces w ON w.event_id = e.id
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(w.payload->'templates') = 'array' THEN w.payload->'templates' ELSE '[]'::jsonb END) t
      WHERE e.org_id = $1 AND t->'review'->>'status' IN ('REQUESTING', 'INSPECTING', 'UNCONFIRMED')
        AND COALESCE(t->>'archived', 'false') <> 'true' AND COALESCE(e.payload->>'stage', '') <> 'ARCHIVED'
        AND (t->'review'->>'requestedAt')::timestamptz < now() - interval '1 minute'
        AND ($3::text IS NULL OR COALESCE(t->>'kakaoChannel', $3) = $3)
      ORDER BY t->'review'->>'checkedAt' NULLS FIRST LIMIT $2`,
    [LEGACY_ORG_ID, limit, provider.state.alimtalkChannel || null]
  );
  for (const row of rows.rows) await runTemplateReview(database, provider, { eventId: row.event_id, templateId: row.template_id, submit: false });
  return rows.rows.length;
}

module.exports = { channelMoved, forChannel, settleChannel, markChannel, sameWording, CATEGORIES, DEFAULT_CATEGORY, LOCKED, category, requestReview, checkReview, runTemplateReview, checkPendingReviews };
