'use strict';
// 저장할 수 없는 글자(NUL, 반쪽만 남은 이모지)가 저장까지 가면 PostgreSQL의 jsonb가 거절해 「요청을 처리하지 못했습니다」(500)만 보인다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { parseBody, cut } = require('../server/stored-text.mts');
const { clean } = require('../server/commands/shared.ts');
const { readJsonBody } = require('../server/http');
const { decodedSegment } = require('../server/fastify/legacy-http.mts');
const { tierLabel } = require('../server/prize-tiers');
const { normalizeHomeBlocks } = require('../server/attendee-home-blocks');

test('붙여 넣은 글에 섞인 저장할 수 없는 글자만 빠진다', () => {
  const body = JSON.stringify({ name: 'A\u0000B', half: '송년회\ud83c', tail: '\udf89송년회', list: ['\u0000', { 'k\u0000': '🎉 그대로' }], n: 1, no: null });
  assert.deepEqual(parseBody(body), { name: 'AB', half: '송년회', tail: '송년회', list: ['', { k: '🎉 그대로' }], n: 1, no: null });
  assert.deepEqual(parseBody('{"emoji":"\\ud83c\\udf89","typed":"\\\\u0000"}'), { emoji: '🎉', typed: '\\u0000' }, '짝이 맞는 이모지와 글로 적은 \\u0000은 그대로다');
  assert.deepEqual(parseBody(''), {});
  assert.throws(() => parseBody('{'));
});

test('길이로 자를 때 이모지를 반으로 가르지 않는다', () => {
  assert.equal(cut('가나🎉', 3), '가나');
  assert.equal(cut('가나🎉', 4), '가나🎉');
  assert.equal(clean(' 가나🎉 ', 3), '가나');
  const name = 'ㄱ'.repeat(77);
  assert.equal(tierLabel({ name, prize: 'a🎉' }), `${name} a`, '등수와 상품 이름을 합쳐 자를 때');
  const [block] = normalizeHomeBlocks({ custom: [{ id: 'a', title: `${'ㄱ'.repeat(39)}🎉`, body: `${'ㄴ'.repeat(299)}🎉` }] }).custom;
  assert.deepEqual([block.title.length, block.body.length], [39, 299]);
});

test('저장할 수 없는 글자가 든 주소는 없는 주소다', () => {
  assert.deepEqual(['%EA%B0%80', 'a%00', '%00', '%ED%A0%80', '%'].map(decodedSegment), ['가', null, null, null, null]);
});

test('읽을 수 없는 요청은 서버 오류가 아니라 요청의 잘못으로 답한다', async () => {
  for (const [body, message] of [['{', /형식/], ['x'.repeat(60), /너무 큽니다/]]) {
    await assert.rejects(readJsonBody(Readable.from([Buffer.from(body)]), 50), (error) => { assert.equal(error.status, 400); assert.match(error.message, message); return true; });
  }
});
