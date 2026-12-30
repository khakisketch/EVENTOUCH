'use strict';

// 문자·알림톡의 요청을 서버의 진짜 처리(server/commands/content-results.js)에 넣어 보는 행사 하나. 같은 행사를 서버와 화면이 함께 본다.
// 데이터베이스와 발송 업체는 대역이라 실제로 나가는 것은 없다.

const { loadWebModule, EVENT } = require('./web-module.cjs');
const { kakao, messageFacts } = require('./message-facts.cjs');
const { apply, recipientReviewVersion } = require('../../server/commands/content-results');
const { clean, failure } = require('../../server/commands/shared.ts');
const { ticketExpiry, ticketReviewState } = require('../../server/ticket-lifetime');

process.env.EVENTOUCH_PUBLIC_URL = 'https://event.example.test';
const send = loadWebModule(`${EVENT}/messages/send/send-model.ts`);
const { parseCampaign } = loadWebModule(`${EVENT}/messages/shared/message-model.ts`);

const inDays = (days) => new Date(Date.now() + 9 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
const DAY = inDays(10);
const EVENT_ROW = { id: 'e1', name: '데브콘', date: DAY, start: '09:00', end: '18:00' };
const person = (id, name, more = {}) => ({ id, name, phone: `0100000000${id.at(-1)}`, group: '일반', status: 'APPROVED', ticket: `${id}-`.padEnd(40, 'x'), ticketExpiresAt: ticketExpiry(EVENT_ROW, Date.now()), inside: false, everIn: false, ...more });
const TEMPLATES = [
  kakao('guide', '{{이름}}님, {{행사명}} {{행사일}} {{시간}}\n장소 {{장소}} 준비물 {{준비물}}', { buttons: [{ name: '행사 안내', target: 'GUIDE' }] }),
  kakao('qr', '{{이름}}님의 입장 QR', { buttons: [{ name: '입장 QR코드', target: 'TICKET' }] }),
  { id: 'mine', name: '주차 안내', channel: 'SMS', body: '{{이름}}님, 주차장이 바뀌었습니다.', version: 1, archived: false },
];

/** lucky = 럭키번호를 받은 사람. */
function world({ people = [person('p1', '강수아'), person('p2', '임도윤')], integrations = {}, schedule = {}, event = {}, lucky = [] } = {}) {
  const row = { ...EVENT_ROW, ...event };
  const workspace = { venue: { name: '코엑스' }, participants: people, templates: structuredClone(TEMPLATES), messages: [], luckyNumbers: lucky.map((participantId, index) => ({ participantId, number: index + 1 })) };
  const facts = () => messageFacts({
    event: row, integrations, schedule, venue: workspace.venue, templates: workspace.templates, messages: workspace.messages, lucky,
    people: workspace.participants.map((one) => ({ ...one, ticketReview: ticketReviewState(one) })), versions: Object.fromEntries(workspace.participants.map((one) => [one.id, recipientReviewVersion(one)])),
  });
  let made = 0;
  const run = (command, input, commandId = `m${++made}`, connection = {}) => apply({
    command, input: JSON.parse(JSON.stringify(input)), commandId, event: row, workspace, now: new Date().toISOString(), clean, fail: failure, actor: { id: 'u1', role: 'AGENCY' },
    messaging: { connected: true, provider: 'solapi', alimtalkReady: true, ...integrations, ...connection },
    client: { query: async (sql) => (/FROM stored_files/.test(sql) ? { rows: [{ id: 'f1', original_name: '지도.jpg', content_type: 'image/jpeg', size_bytes: 1200 }] } : { rows: [], rowCount: 1 }) },
  });
  /** 화면이 말한 것(stop)과 서버가 한 것(message나 status)을 함께 돌려준다. */
  const press = async (make) => {
    const now = facts();
    const answers = make(now);
    const chosen = send.sendPeople(answers, now.participants);
    const payload = send.sendPayload(answers, now, chosen);
    const stop = send.sendStop(answers, now, chosen, Date.now());
    try {
      const { status, body } = await run('message.create-charset-reviewed', payload);
      return { stop, answers, payload, status, body, id: body.message.id, campaign: parseCampaign(body.message) };
    } catch (error) { if (!error.status) throw error; return { stop, answers, payload, status: error.status, field: error.field }; }
  };
  return { press, run, facts, workspace, row };
}
const take = (way, id, more = {}) => (now) => ({ ...send.takeTemplate({ ...send.emptyAnswers(), way }, id ? now.templates.find((item) => item.id === id) : null, now, Date.now()), ...more });

module.exports = { inDays, person, take, world };
