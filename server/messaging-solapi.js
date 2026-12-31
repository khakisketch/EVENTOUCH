'use strict';

// Solapi (솔라피) outbound messaging adapter.
//
// Written against the published API rather than against a live account, so the
// send path, payload shape and authentication are verifiable now and the only
// thing left for a real account is the credentials. See docs/INTEGRATIONS.md
// for the verification checklist that still requires a live key.
//
// Three properties of the Solapi API shape the design here:
//
//  1. Authentication is HMAC-SHA256 over date+salt with the API secret, not a
//     bearer token. A fresh salt is required per request and the clock must be
//     within 15 minutes of theirs.
//  2. POST /messages/v4/send-many/detail answers with what it *accepted*. A 2xx
//     does not mean a message reached a handset, so acceptance and delivery are
//     tracked as separate states and delivery is confirmed by polling.
//  3. Recipient numbers must be digits only. Product data stores them with
//     hyphens, so normalisation is mandatory or every send fails.

const crypto = require('node:crypto');
const { findSmsTextIssue } = require('../apps/web/lib/sms-text-validation.cjs');
const { buttonLinkText } = require('./alimtalk-buttons');

const API_HOST = 'https://api.solapi.com';
const SEND_PATH = '/messages/v4/send-many/detail';
const LIST_PATH = '/messages/v4/list';
const REQUEST_TIMEOUT_MS = 15000;

// One group read pulls at most this many pages; with the default 500-entry
// page that bounds a single campaign's id recovery to 10,000 entries.
const MAX_GROUP_PAGES = 20;

// Ids asked about in one result lookup. They travel in the address, and Solapi refuses one with 500 ids (414).
const POLL_BATCH = 100;

// Solapi's published limits: 90 bytes for SMS, 2000 for LMS. Korean characters
// count as two bytes, which is why the SMS limit is often quoted as 45 chars.
const SMS_MAX_BYTES = 90;
const LMS_MAX_BYTES = 2000;
const SUBJECT_MAX_BYTES = 40;

// Reasons a message can be rejected before it is ever registered.
const MESSAGE_TYPES = new Set(['SMS', 'LMS', 'MMS', 'ALIMTALK']);

// A refusal made here never reaches the provider, so nobody else writes the
// reason down: the history only said 「접수가 거부되었습니다」 and the operator
// could not tell what to fix (owner 2026-12-30).
const REFUSALS = {
  NO_RECIPIENT: '연락처가 없습니다',
  TOO_LONG: '보낼 수 있는 길이를 넘었습니다',
  UNSUPPORTED_CHANNEL: '이 방법으로는 보낼 수 없습니다',
  MMS_IMAGE_REQUIRED: '함께 보낼 사진이 없습니다',
  ALIMTALK_NOT_CONFIGURED: '카카오 채널이 연결되지 않았습니다',
};

// MMS carries a photo: Solapi documents JPG up to 200KB with text up to
// 2000 bytes. PNG/WebP uploads are rejected here rather than charged and
// failed provider-side, where the error would be harder to act on.
const MMS_IMAGE_MAX_BYTES = 200 * 1024;
const MMS_IMAGE_TYPES = new Set(['image/jpeg']);

function providerConfig(env = process.env) {
  const apiKey = String(env.SOLAPI_API_KEY || '').trim();
  const apiSecret = String(env.SOLAPI_API_SECRET || '').trim();
  const sender = String(env.SOLAPI_SENDER || '').trim();
  const kakaoPfId = String(env.SOLAPI_KAKAO_PFID || '').trim();
  const host = String(env.SOLAPI_API_HOST || API_HOST).trim().replace(/\/+$/, '');
  return {
    apiKey,
    apiSecret,
    sender,
    kakaoPfId,
    host,
    // Both halves are needed to sign a request; a key without its secret
    // cannot authenticate, and treating that as "connected" would mark
    // campaigns as sent while nothing could leave the server.
    configured: Boolean(apiKey && apiSecret && sender),
    // Alimtalk additionally needs a channel; without it those sends are stopped
    // before anything is recorded (alimtalkChannelGuard in content-results.js).
    kakaoReady: Boolean(apiKey && apiSecret && sender && kakaoPfId),
  };
}

// Which KakaoTalk channel is connected, without naming it: Kakao approves a template for one channel, so approvals and
// reservations keep this mark (server/alimtalk-review.js).
function channelMark(config) {
  return config.kakaoReady ? crypto.createHash('sha256').update(config.kakaoPfId).digest('hex').slice(0, 16) : null;
}

function messagingStateFromConfig(config) {
  return {
    connected: config.configured,
    sender: config.configured ? config.sender : null,
    alimtalkReady: config.kakaoReady,
    alimtalkChannel: channelMark(config),
    provider: config.configured ? 'solapi' : null,
  };
}

function messagingState(env = process.env) {
  return messagingStateFromConfig(providerConfig(env));
}

// Product data stores numbers as "010-1234-5678" or with spaces; Solapi
// requires digits only.
function normalizePhone(value) {
  return String(value == null ? '' : value).replace(/[^0-9]/g, '');
}

// Korean text is two bytes per character in the encoding Solapi counts, so
// counting characters would badly under-estimate and turn a long notice into a
// failed SMS.
function messageBytes(text) {
  let bytes = 0;
  for (const char of String(text == null ? '' : text)) {
    bytes += char.codePointAt(0) > 0x7f ? 2 : 1;
  }
  return bytes;
}

function messageSubject(subject) {
  let prefix = '', bytes = 0;
  for (const character of String(subject || '').trim()) {
    const next = messageBytes(character);
    if (bytes + next > SUBJECT_MAX_BYTES) break;
    prefix += character; bytes += next;
  }
  return prefix;
}

// Which type Solapi will pick for plain text. Mirrors its documented
// autoTypeDetect so the operator can be told honestly what will be sent and
// charged for.
function resolveTextType(text) {
  const bytes = messageBytes(text);
  if (bytes > LMS_MAX_BYTES) return { type: null, reason: 'TOO_LONG', bytes };
  // A long notice would silently become a pricier LMS; that is the correct
  // outcome, but the caller should know it happened.
  return { type: bytes > SMS_MAX_BYTES ? 'LMS' : 'SMS', reason: null, bytes };
}

function typedFor(channel, text) {
  const requested = String(channel || '').toUpperCase();
  if (!MESSAGE_TYPES.has(requested)) return { type: null, reason: 'UNSUPPORTED_CHANNEL' };
  if (requested === 'ALIMTALK') {
    const characters = Array.from(String(text == null ? '' : text)).length;
    return { type: characters > 1000 ? null : 'ATA', reason: characters > 1000 ? 'TOO_LONG' : null, bytes: messageBytes(text) };
  }
  if (requested === 'MMS') {
    const bytes = messageBytes(text);
    return bytes > LMS_MAX_BYTES
      ? { type: null, reason: 'TOO_LONG', bytes }
      : { type: 'MMS', reason: null, bytes };
  }
  if (requested === 'LMS') {
    const bytes = messageBytes(text);
    return bytes > LMS_MAX_BYTES
      ? { type: null, reason: 'TOO_LONG', bytes }
      : { type: 'LMS', reason: null, bytes };
  }
  return resolveTextType(text);
}

function signRequest({ apiKey, apiSecret, date, salt }) {
  return crypto.createHmac('sha256', apiSecret).update(date + salt).digest('hex');
}

function authorizationHeader(config, { now = new Date(), salt = crypto.randomBytes(16).toString('hex') } = {}) {
  const date = now.toISOString();
  const signature = signRequest({ apiKey: config.apiKey, apiSecret: config.apiSecret, date, salt });
  return `HMAC-SHA256 apiKey=${config.apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

// Solapi template placeholders are "#{이름}" while this product writes
// "{{이름}}". Keeping the mapping in one place means the product's own copy
// stays readable and the translation is testable.
function templateVariables(text, values) {
  const variables = {};
  for (const [name, value] of Object.entries(values || {})) {
    if (String(text || '').includes(`{{${name}}}`)) variables[`#{${name}}`] = String(value == null ? '' : value);
  }
  return variables;
}

function renderText(text, values) {
  return String(text || '').replace(/\{\{([^{}]*)\}\}/g, (whole, name) => {
    const value = (values || {})[name];
    return value == null ? whole : String(value);
  });
}

function createSolapiProvider(config, { fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS, host = config.host } = {}) {
  const enabled = Boolean(config && config.configured);

  async function call(path, { method = 'GET', body, query } = {}) {
    if (typeof fetchImpl !== 'function') {
      return { ok: false, reason: 'NO_TRANSPORT', error: '서버에서 외부 요청을 보낼 수 없습니다' };
    }
    const url = new URL(host + path);
    for (const [key, value] of Object.entries(query || {})) {
      // A list is sent as one repeated key per value (messageIds=A&messageIds=B).
      if (Array.isArray(value)) for (const item of value) url.searchParams.append(key, String(item));
      else if (value != null && value !== '') url.searchParams.set(key, String(value));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url.toString(), {
        method,
        headers: {
          'content-type': 'application/json',
          authorization: authorizationHeader(config),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch (err) {
        payload = null;
      }
      if (!response.ok) {
        // Absence is an explicit, checkable signal: only a 404 means the
        // supplier has no record under this id. Anything else (429, 5xx,
        // auth failures) says nothing about absence, so it keeps its own
        // reason and the caller must treat it as unknown rather than absent.
        const absent = response.status === 404;
        return {
          ok: false,
          reason: absent ? 'NOT_FOUND' : response.status === 429 ? 'RATE_LIMITED' : 'PROVIDER_REJECTED',
          status: response.status,
          retryAfterSeconds: Number(response.headers && response.headers.get && response.headers.get('x-retry-after')) || null,
          // 솔라피는 까닭을 errorMessage에, 부호를 errorCode에 준다: 부호만 적으면 운영자가 무엇을 고칠지 모른다.
          error: (payload && (payload.errorMessage || payload.message || payload.errorCode)) || `발송 업체가 요청을 거절했습니다 (${response.status})`,
          payload,
        };
      }
      return { ok: true, payload };
    } catch (error) {
      const aborted = error && (error.name === 'AbortError' || error.code === 'ABORT_ERR');
      return {
        ok: false,
        reason: aborted ? 'TIMEOUT' : 'TRANSPORT',
        error: aborted ? '발송 업체의 답이 늦어 받았는지 확인하지 못했습니다' : '발송 업체에 연결하지 못했습니다',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // Builds the body Solapi expects for one recipient: digits-only number,
  // explicit type, and kakaoOptions for alimtalk. Returns a rejection instead
  // of sending something that would be charged and then fail.
  function buildMessage({ channel, to, text, subject, variables, sender, pfId, templateId, imageId, smsFallback, buttons }) {
    const number = normalizePhone(to);
    if (!number) return { error: 'NO_RECIPIENT' };

    const rendered = renderText(text, variables);
    const planned = typedFor(channel, rendered);
    if (planned.reason === 'TOO_LONG') return { error: 'TOO_LONG', bytes: planned.bytes };
    if (planned.reason) return { error: planned.reason };
    if ((planned.type !== 'ATA' || smsFallback !== false) && findSmsTextIssue(rendered)) {
      return { error: 'SMS_CHARSET_UNSUPPORTED', field: 'body' };
    }
    if ((planned.type === 'LMS' || planned.type === 'MMS') && findSmsTextIssue(messageSubject(subject))) {
      return { error: 'SMS_CHARSET_UNSUPPORTED', field: 'title' };
    }

    const message = { to: number, from: normalizePhone(sender || config.sender), type: planned.type };

    if (planned.type === 'MMS') {
      // The photo is uploaded once per campaign (uploadImage) and referenced
      // here; sending an MMS without an image would be charged as a photo
      // message with nothing to show.
      if (!imageId) return { error: 'MMS_IMAGE_REQUIRED' };
      message.imageId = imageId;
      message.text = rendered;
      const trimmed = messageSubject(subject);
      if (trimmed) message.subject = trimmed;
      return { message, plannedType: planned.type, bytes: planned.bytes };
    }

    if (planned.type === 'ATA') {
      if (!(pfId || config.kakaoPfId) || !templateId) {
        // Without a channel and template there is nothing to send; falling
        // back to text is the caller's decision, not a silent substitution.
        return { error: 'ALIMTALK_NOT_CONFIGURED' };
      }
      message.kakaoOptions = {
        pfId: pfId || config.kakaoPfId,
        templateId,
        // Keep the operator's choice available so a failed alimtalk still
        // reaches the attendee by text.
        disableSms: smsFallback === false,
      };
      message.text = rendered;
      const mapped = templateVariables(`${text}\n${buttonLinkText(buttons)}`, variables);
      if (Object.keys(mapped).length) message.kakaoOptions.variables = mapped;
    } else {
      message.text = rendered;
      if (planned.type === 'LMS') {
        const trimmed = messageSubject(subject);
        if (trimmed) message.subject = trimmed;
      }
    }
    return { message, plannedType: planned.type, bytes: planned.bytes };
  }

  async function sendBatch(batch, { submissionId } = {}) {
    if (!enabled) return { accepted: false, reason: 'NOT_CONFIGURED' };
    const messages = [];
    const rejected = [];

    for (const item of batch) {
      const built = buildMessage(item);
      if (built.error) rejected.push({ participantId: item.participantId, reason: built.error, error: REFUSALS[built.error], bytes: built.bytes, ...(built.field ? { field: built.field } : {}) });
      else {
        if (submissionId) built.message.customFields = { eventouchSubmissionId: submissionId };
        messages.push({ ...built, participantId: item.participantId });
      }
    }

    // A known unsupported character must never cause the remaining
    // recipients to be sent a partially reviewed campaign.
    if (rejected.some(item => item.reason === 'SMS_CHARSET_UNSUPPORTED')) {
      return { accepted: false, reason: 'SMS_CHARSET_UNSUPPORTED', rejected: batch.map(item => ({ participantId: item.participantId, reason: 'SMS_CHARSET_UNSUPPORTED', error: '문자로 보낼 수 없는 글자가 있어 전체 발송을 보류했습니다.' })) };
    }

    if (!messages.length) return { accepted: false, reason: 'ALL_REJECTED', rejected };

    const result = await call(SEND_PATH, {
      method: 'POST',
      body: { messages: messages.map((entry) => entry.message), showMessageList: true },
    });
    if (!result.ok) return { accepted: false, ...result, rejected };

    const groupId = result.payload?.groupInfo?.groupId;
    const failed = result.payload?.failedMessageList;
    if (typeof groupId !== 'string' || !groupId || !Array.isArray(failed)) {
      return { accepted: false, reason: 'UNCONFIRMED', rejected };
    }
    const failedByNumber = new Map();
    for (const entry of failed) failedByNumber.set(normalizePhone(entry.to), entry);

    const registered = [];
    for (const entry of messages) {
      const number = entry.message.to;
      const failure = failedByNumber.get(number);
      if (failure) {
        registered.push({
          participantId: entry.participantId,
          accepted: false,
          reason: 'PROVIDER_REJECTED',
          error: failure.statusMessage || '발송 업체가 받지 않았습니다',
          statusCode: failure.statusCode || null,
        });
        continue;
      }
      registered.push({
        participantId: entry.participantId,
        accepted: true,
        type: entry.plannedType,
        bytes: entry.bytes,
      });
    }

    return {
      accepted: true,
      rejected,
      registered,
      groupId,
      // Acceptance is not delivery: the caller must poll before claiming SENT.
      deliveryUnconfirmed: true,
    };
  }

  // Message ids are needed to poll, and Solapi returns them through the list
  // endpoint keyed by group rather than in the send response, so they are read
  // back from the group.
  //
  // Pagination follows the documented contract: the response's nextKey is sent
  // back as the next request's startKey until it is absent. A cursor that does
  // not advance (same or repeated key) stops the loop instead of re-reading
  // the same page forever; at most MAX_GROUP_PAGES pages are read so one
  // campaign cannot pull an unbounded list into memory. Any stop with a next
  // page still pending is reported as truncated:true, so a caller can never
  // mistake a partial collection for a complete one.
  async function groupMessages(groupId, { limit = 500 } = {}) {
    const collected = {};
    const seenCursors = new Set(['']);
    let startKey = '';
    for (let page = 0; page < MAX_GROUP_PAGES; page += 1) {
      const result = await call(LIST_PATH, {
        query: { groupId, limit, ...(startKey ? { startKey } : {}) },
      });
      if (!result.ok) return { ok: false, ...result };
      const list = (result.payload && result.payload.messageList) || {};
      for (const [id, value] of Object.entries(list)) collected[id] = value;
      const next = result.payload && result.payload.nextKey;
      if (!next) return { ok: true, messages: collected };
      if (seenCursors.has(next)) return { ok: true, messages: collected, truncated: true, pages: page + 1 };
      seenCursors.add(next);
      startKey = next;
    }
    // The page cap stopped the walk with a cursor still pending: pages were
    // left unread, so this collection must not read as complete.
    return { ok: true, messages: collected, truncated: true, pages: MAX_GROUP_PAGES };
  }

  // The list API returns message metadata but does not filter on it.
  // Restrict the read to the sender and submission window, then match the
  // opaque token exactly. An empty or incomplete lookup proves no absence.
  async function findSubmission({ id, at }) {
    const time = Date.parse(at);
    if (!id || !Number.isFinite(time)) return { ok: false };
    const query = {
      criteria: 'from', cond: 'eq', value: normalizePhone(config.sender),
      startDate: new Date(time - 5 * 60000).toISOString(),
      endDate: new Date(time + 30 * 60000).toISOString(),
      limit: 500,
    };
    const messages = Object.create(null);
    const groups = new Set();
    const cursors = new Set(['']);
    let startKey = '';
    for (let page = 0; page < MAX_GROUP_PAGES; page += 1) {
      const result = await call(LIST_PATH, { query: { ...query, ...(startKey ? { startKey } : {}) } });
      if (!result.ok || !result.payload?.messageList) break;
      for (const entry of Object.values(result.payload.messageList)) {
        if (entry?.customFields?.eventouchSubmissionId !== id ||
          typeof entry.groupId !== 'string' || !entry.groupId ||
          typeof entry.messageId !== 'string' || !entry.messageId) continue;
        groups.add(entry.groupId);
        messages[entry.messageId] = { messageId: entry.messageId, to: entry.to };
      }
      const next = result.payload.nextKey;
      if (!next || cursors.has(next)) break;
      cursors.add(next);
      startKey = next;
    }
    return groups.size === 1 ? { ok: true, groupId: [...groups][0], messages } : { ok: false };
  }

  async function pollResults(messageIds) {
    if (!enabled) return { ok: false, reason: 'NOT_CONFIGURED' };
    const ids = [...new Set((messageIds || []).filter(Boolean))];
    if (!ids.length) return { ok: true, results: {} };

    // One key per id: a JSON array or a comma list is answered with 200 and an empty list, which reads as
    // "still sending" forever.
    const results = Object.create(null);
    for (let offset = 0; offset < ids.length; offset += POLL_BATCH) {
      const slice = ids.slice(offset, offset + POLL_BATCH);
      const result = await call(LIST_PATH, { query: { messageIds: slice, limit: POLL_BATCH } });
      if (!result.ok) return { ok: false, ...result };
      const list = (result.payload && result.payload.messageList) || {};
      for (const id of slice) {
        const value = list[id];
        if (value?.messageId === id) results[id] = interpretStatus(value);
      }
    }
    return { ok: true, results };
  }

  // Uploads one campaign photo to Solapi storage and returns its image id
  // for MMS sends (POST /storage/v1/files, base64 per the vendor SDKs).
  // One upload serves the whole campaign; the id is referenced, never the
  // bytes, so recipient payloads stay small. JPEG magic bytes are checked
  // because the documented MMS contract is JPG — a PNG would be accepted
  // here and then fail provider-side with a worse error.
  async function uploadImage({ bytes, name }) {
    if (!enabled) return { ok: false, reason: 'NOT_CONFIGURED', error: '발송 업체가 연결되지 않았습니다' };
    const buffer = Buffer.isBuffer(bytes) ? bytes : null;
    if (!buffer || !buffer.length) return { ok: false, reason: 'NO_IMAGE', error: 'MMS 이미지를 확인하세요' };
    if (buffer.length > MMS_IMAGE_MAX_BYTES) {
      return { ok: false, reason: 'IMAGE_TOO_LARGE', error: 'MMS 이미지는 JPG 200KB 이하만 가능합니다', bytes: buffer.length };
    }
    if (!(buffer.length > 2 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)) {
      return { ok: false, reason: 'IMAGE_TYPE', error: 'MMS 이미지는 JPG 형식을 사용하세요' };
    }
    const result = await call('/storage/v1/files', {
      method: 'POST',
      body: {
        type: 'MMS',
        file: buffer.toString('base64'),
        ...(String(name || '').trim() ? { name: String(name).trim().slice(0, 200) } : {}),
      },
    });
    if (!result.ok) return { ok: false, ...result };
    const payload = result.payload || {};
    const nested = payload.file && typeof payload.file === 'object' ? payload.file : {};
    const imageId = payload.fileId || payload.imageId || payload.id || nested.fileId || nested.imageId || null;
    if (!imageId) {
      return { ok: false, reason: 'UPLOAD_UNEXPECTED', error: '발송 업체가 사진을 받았는지 확인하지 못했습니다', payload };
    }
    return { ok: true, imageId };
  }

  // Alimtalk templates (/kakao/v2/templates). Paths and fields follow the vendor SDK (solapi 6.1.0); the
  // inspection request itself is not wrapped by the SDK, only its cancel counterpart.
  async function findTemplate({ templateId, name }) {
    if (!config.kakaoReady) return { ok: false, reason: 'NOT_CONFIGURED' };
    if (templateId) {
      const result = await call(`/kakao/v2/templates/${encodeURIComponent(templateId)}`);
      if (result.ok) return { ok: true, template: result.payload };
      return result.reason === 'NOT_FOUND' ? { ok: true, template: null } : result;
    }
    const seen = new Set(['']);
    let startKey = '';
    for (let page = 0; page < MAX_GROUP_PAGES; page += 1) {
      const result = await call('/kakao/v2/templates', { query: { channelId: config.kakaoPfId, limit: 100, startKey } });
      if (!result.ok) return result;
      if (!Array.isArray(result.payload?.templateList)) return { ok: false, reason: 'UNCONFIRMED' };
      const template = result.payload.templateList.find((item) => item && item.name === name);
      if (template) return { ok: true, template };
      const next = result.payload.nextKey;
      if (!next) return { ok: true, template: null };
      if (seen.has(next)) break;
      seen.add(next);
      startKey = next;
    }
    // Pages were left unread, so absence is not proven and nothing may be created from it.
    return { ok: false, reason: 'UNCONFIRMED' };
  }
  const createTemplate = (body) => call('/kakao/v2/templates', { method: 'POST', body: { ...body, channelId: config.kakaoPfId } });
  const updateTemplate = (templateId, body) => call(`/kakao/v2/templates/${encodeURIComponent(templateId)}`, { method: 'PUT', body });
  const requestInspection = (templateId) => call(`/kakao/v2/templates/${encodeURIComponent(templateId)}/inspection`, { method: 'PUT', body: {} });

  return { sendBatch, pollResults, groupMessages, findSubmission, uploadImage, findTemplate, createTemplate, updateTemplate, requestInspection, state: messagingStateFromConfig(config), buildMessage, call };
}

// Solapi reports an accepted message as PENDING/SENDING and only settles to
// COMPLETE later. Treating a submission as delivered is exactly the failure
// this product must not have, so anything unresolved stays pending.
function interpretStatus(entry) {
  const status = String((entry && entry.status) || '').toUpperCase();
  const statusCode = String((entry && entry.statusCode) || '');
  const base = {
    messageId: entry && entry.messageId,
    type: entry && entry.type,
    replacement: Boolean(entry && entry.replacement),
    reason: (entry && entry.reason) || null,
    statusCode: statusCode || null,
    receivedAt: (entry && entry.dateReceived) || null,
  };
  if (status !== 'COMPLETE' || ['2000', '3000', '3014', '3048'].includes(statusCode)) {
    return { ...base, state: 'PENDING' };
  }
  if (statusCode === '4000') return { ...base, state: 'DELIVERED' };
  if (/^[123]\d{3}$/.test(statusCode)) return { ...base, state: 'FAILED' };
  return { ...base, state: 'PENDING' };
}

module.exports = {
  createSolapiProvider,
  providerConfig,
  channelMark,
  messagingState,
  normalizePhone,
  messageBytes,
  messageSubject,
  resolveTextType,
  typedFor,
  authorizationHeader,
  templateVariables,
  renderText,
  interpretStatus,
  SMS_MAX_BYTES,
  LMS_MAX_BYTES,
  SUBJECT_MAX_BYTES,
  MMS_IMAGE_MAX_BYTES,
};
