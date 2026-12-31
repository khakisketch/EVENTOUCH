'use strict';

// 문자·알림톡 화면이 읽는 행사 하나. 서버가 주는 모양(bootstrap)으로 적고 화면의 읽기(parseMessagesBootstrap)를 그대로 거친다.

const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./web-module.cjs');

const page = loadWebModule(`${EVENT}/messages/shared/use-messages-data.ts`);

const NOW = Date.parse('2026-12-30T03:00:00.000Z'); // 한국 시각 12월 30일 낮 12시
const VERSION = 'a'.repeat(64);
const person = (id, name, more = {}) => ({ id, name, company: '', group: '일반', phone: '010-0000-0001', status: 'APPROVED', inside: false, everIn: false, ticketReview: 'valid', ...more });
const PEOPLE = [
  person('p1', '강수아'),
  person('p2', '임도윤', { inside: true, everIn: true }),
  person('p3', '황다은', { status: 'PENDING' }),
  person('p4', '오지후', { status: 'CANCELLED' }),
  person('p5', '서예린', { status: 'WAITLIST' }),
];

/** 화면이 묻는 두 가지(누구인지, 행사)의 답. */
function messageReads({ user = { id: 'u1', role: 'AGENCY' }, memberships = [], event = {}, people = PEOPLE, templates = [], messages = [], integrations = {}, schedule = {}, autoNotify, venue = { name: '코엑스 그랜드볼룸' }, versions, lucky = [] } = {}) {
  return {
    meData: { user },
    bootstrapData: { state: {
      memberships,
      events: [{ id: 'e1', name: '데브콘', date: '2027-01-07', start: '09:00', end: '18:00', stage: 'READY', ...event }],
      integrations: { connected: true, sender: '0212345678', provider: 'solapi', alimtalkReady: true, ...integrations },
      messageSchedule: schedule && { observedAt: new Date(NOW).toISOString(), autoConfigured: true, eligibleForAuto: true, workerStarted: true, blocked: [], ...schedule },
      recipientReviewVersions: versions ?? Object.fromEntries(people.map((one) => [one.id, VERSION])),
      workspaces: { e1: { venue, participants: people, templates, messages, autoNotify, luckyNumbers: lucky.map((participantId, index) => ({ participantId, number: index + 1 })) } },
    } },
  };
}

function messageFacts(options) {
  const read = page.parseMessagesBootstrap({ eventId: 'e1', meOk: true, bootstrapOk: true, ...messageReads(options) });
  assert.equal(read.kind, 'ready');
  return read.ready;
}

const kakao = (id, body, more = {}) => ({ id, name: id, channel: 'ALIMTALK', body, solapiTemplateId: `KA-${id}`, version: 1, ...more });

module.exports = { NOW, VERSION, PEOPLE, person, kakao, messageReads, messageFacts };
