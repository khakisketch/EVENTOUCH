'use strict';

// The five messages every event starts with. 「템플릿 설정」 lists them like any saved template (edit, turn on or off)
// and 「보내기」 offers the ones that are on. An event stores one only once it was changed, so nothing is seeded and an
// older event has them too. audience/schedule: what 「보내기」 also fills in when the message is picked.
const BASIC_TEMPLATES = Object.freeze([
  { id: 'basic-reminder', name: '전날 안내', description: '참가 확정 · 행사 하루 전 18:00', audience: 'approved', schedule: { days: 1, time: '18:00' },
    body: '안녕하세요 {{이름}}님, 내일 {{행사명}}에서 뵙겠습니다.\n일시: {{행사일}}\n입장할 때 아래 티켓의 QR을 보여 주세요.\n{{티켓링크}}' },
  { id: 'basic-entry', name: '입장 안내', description: '확정자 중 미입장 · 지금', audience: 'not-entered', schedule: null,
    body: '{{이름}}님, {{행사명}} 입장이 시작되었습니다.\n입구에서 아래 티켓의 QR을 보여 주세요.\n{{티켓링크}}' },
  { id: 'basic-change', name: '일정·장소 변경', description: '참가 확정 · 지금', audience: 'approved', schedule: null,
    body: '[{{행사명}}] 변경 안내\n{{이름}}님, 행사 정보가 바뀌어 알려 드립니다.\n- 변경 전: \n- 변경 후: \n문의: ' },
  { id: 'basic-winner', name: '당첨 안내', description: '직접 고른 당첨자 · 지금', audience: null, schedule: null,
    body: '{{이름}}님, 축하합니다! {{행사명}} 추첨에 당첨되었습니다.\n럭키 번호: {{럭키번호}}\n경품 수령처에서 티켓을 보여 주세요.' },
  { id: 'basic-thanks', name: '감사 인사', description: '참가 확정 · 행사 다음 날 10:00', audience: 'approved', schedule: { days: -1, time: '10:00' },
    body: '{{이름}}님, {{행사명}}에 함께해 주셔서 감사합니다.\n다음 행사에서 다시 뵙겠습니다.' },
].map((item) => Object.freeze(item)));

function isBasicTemplate(id) {
  return BASIC_TEMPLATES.some((item) => item.id === id);
}

// The record an event would store for a basic message it has not changed yet (version 0), or null for any other id.
function basicTemplateRecord(id) {
  const basic = BASIC_TEMPLATES.find((item) => item.id === id);
  return basic ? {
    id: basic.id, name: basic.name, channel: 'SMS', body: basic.body, solapiTemplateId: null,
    description: basic.description, version: 0, archived: false, buttons: [],
  } : null;
}

// Every template of one event: its own first, then the basic five (the stored version where one was changed).
// One the operator deleted stays stored as a marked row and is never listed.
function withBasicTemplates(stored) {
  const rows = Array.isArray(stored) ? stored : [];
  return [
    ...rows.filter((item) => !isBasicTemplate(item?.id)),
    ...BASIC_TEMPLATES.map((basic) => rows.find((item) => item?.id === basic.id) ?? basicTemplateRecord(basic.id)),
  ].filter((item) => item?.deleted !== true);
}

module.exports = { BASIC_TEMPLATES, isBasicTemplate, basicTemplateRecord, withBasicTemplates };
