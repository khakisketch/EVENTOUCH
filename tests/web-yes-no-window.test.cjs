const assert = require('node:assert/strict');
const test = require('node:test');
const { EVENT, loadWebModule, readWeb } = require('./helpers/web-module.cjs');

const { splitAsk } = loadWebModule('app/console/console-ui/split-ask.ts');
const { statusAsk, statusDone, sendsConfirmText } = loadWebModule(`${EVENT}/participants/status-words.ts`);

test('the asking sentence becomes the heading and the rest the explanation', () => {
  assert.deepEqual(splitAsk('이 문제를 지울까요?'), { question: '이 문제를 지울까요?', rest: '' });
  assert.deepEqual(splitAsk('박시우님의 신청을 취소할까요? 받은 티켓은 쓸 수 없게 됩니다. 되돌리려면 다시 승인해야 합니다.'),
    { question: '박시우님의 신청을 취소할까요?', rest: '받은 티켓은 쓸 수 없게 됩니다. 되돌리려면 다시 승인해야 합니다.' });
  assert.deepEqual(splitAsk('저장하지 않은 변경이 있습니다. 버리고 계속할까요?'), { question: '버리고 계속할까요?', rest: '저장하지 않은 변경이 있습니다.' });
  assert.deepEqual(splitAsk('첫 줄입니다.\n\n지금 보낼까요?\n보낸 뒤에는 취소할 수 없습니다.'), { question: '지금 보낼까요?', rest: '첫 줄입니다. 보낸 뒤에는 취소할 수 없습니다.' });
});

test('names in quotes, dates and numbers never split the sentence', () => {
  assert.equal(splitAsk('‘어디로 갈까요? 투표’ 장면을 띄울까요? 지금 나가던 화면이 바뀝니다.').question, '‘어디로 갈까요? 투표’ 장면을 띄울까요?');
  assert.equal(splitAsk('〈6. 13. 안내〉 문구를 지울까요?').question, '〈6. 13. 안내〉 문구를 지울까요?');
  assert.equal(splitAsk('2026. 6. 13. 행사를 지울까요? 되돌릴 수 없습니다.').question, '2026. 6. 13. 행사를 지울까요?');
});

test('without a question the caller falls back to the button name', () => {
  assert.deepEqual(splitAsk('참가자에게 결과가 보입니다.'), { question: '', rest: '참가자에게 결과가 보입니다.' });
  assert.match(readWeb('app/console/console-ui/ConsoleConfirm.tsx'), /question=\{question \?\? \(split\.question \|\| confirmLabel\)\}/);
});

test('every yes/no window is the one small step window', () => {
  const confirm = readWeb('app/console/console-ui/ConsoleConfirm.tsx');
  assert.match(confirm, /<StepDialog/);
  assert.doesNotMatch(confirm, /ConsoleDialog/);
  assert.match(confirm, /secondary=\{\{ label: cancelLabel, onPress: onCancel \}\}/);
  assert.match(confirm, /danger: tone === "danger"/);
  const dialog = readWeb('app/console/console-ui/ConsoleDialog.tsx');
  assert.match(dialog, /presentation\?: "stage" \| "steps";/);
});

test('changing a status asks and answers with what is done', () => {
  assert.deepEqual(statusAsk('박시우', 'PENDING', 'APPROVED'), { question: '박시우님의 참가를 승인할까요?', sub: '', yes: '승인' });
  assert.equal(statusAsk('박시우', 'WAITLIST', 'APPROVED').question, '박시우님의 참가를 확정할까요?');
  assert.equal(statusAsk('박시우', 'CANCELLED', 'APPROVED').question, '취소한 박시우님의 신청을 다시 승인할까요?');
  assert.deepEqual(statusAsk('박시우', 'APPROVED', 'WAITLIST'), { question: '박시우님을 대기 명단으로 옮길까요?', sub: '다시 확정하기 전에는 입장할 수 없습니다.', yes: '옮기기' });
  assert.equal(statusAsk('박시우', 'CANCELLED', 'PENDING').sub, '');
  assert.equal(statusDone('박시우', 'PENDING', 'APPROVED'), '박시우님의 참가를 승인했습니다.');
  assert.equal(statusDone('박시우', 'WAITLIST', 'APPROVED'), '박시우님의 참가를 확정했습니다.');
  assert.equal(statusDone('박시우', 'APPROVED', 'CANCELLED'), '박시우님의 신청을 취소했습니다.');
});

test('approving says when a text goes out by itself', () => {
  assert.equal(sendsConfirmText({ autoNotify: { rules: { confirmed: { enabled: true } } } }), true);
  for (const workspace of [null, {}, { autoNotify: null }, { autoNotify: { rules: { confirmed: { enabled: false } } } }, { autoNotify: { rules: { reminder: { enabled: true } } } }]) {
    assert.equal(sendsConfirmText(workspace), false);
  }
});
