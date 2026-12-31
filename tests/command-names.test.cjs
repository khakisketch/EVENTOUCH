'use strict';

// 서버 명령을 사람 말로 부르는 이름은 한 곳(apps/web/lib/command-names.ts)에만 있다.
// 활동 기록(팀·권한), 처리 결과 확인, 조직 전환 안내가 저마다 다른 말로 부르지 않게 지킨다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadWebModule, readWeb } = require('./helpers/web-module.cjs');

const SERVER = path.join(__dirname, '..', 'server');
const { COMMAND_NAMES, commandName } = loadWebModule('lib/command-names.ts');

// 명령이 아니라 읽기·권한의 이름이라 사람에게 보일 일이 없다.
const NOT_COMMANDS = new Set(['arrival.read', 'participants.write']);

/** 서버가 명령을 등록할 때 쓰는 모양(`'desk.save': …`)을 모은다. */
function serverCommands() {
  const names = new Set();
  for (const folder of [SERVER, path.join(SERVER, 'commands')]) {
    for (const file of fs.readdirSync(folder).filter((name) => name.endsWith('.js'))) {
      const source = fs.readFileSync(path.join(folder, file), 'utf8');
      for (const [, name] of source.matchAll(/^\s*'([a-z][A-Za-z]*(?:\.[A-Za-z][A-Za-z-]*)+)':\s/gmu)) names.add(name);
    }
  }
  return [...names].filter((name) => !NOT_COMMANDS.has(name));
}

test('서버가 아는 명령에는 모두 사람 말 이름이 있다', () => {
  const commands = serverCommands();
  assert.ok(commands.length > 120, `서버 명령을 제대로 모았다(${commands.length}개)`);
  assert.deepEqual(commands.filter((name) => commandName(name) === null), []);
});

test('이름은 화면과 같은 말이고 코드값이나 예전 낱말이 섞이지 않는다', () => {
  for (const [command, name] of Object.entries(COMMAND_NAMES)) {
    assert.match(name, /[가-힣]/u, `${command}: 한글 이름`);
    assert.doesNotMatch(name, /[a-z]\.[a-z]|데스크|네임택|공급사|수신자|전광판|타임테이블|참여 프로그램/u, `${command}: ${name}`);
  }
  for (const [command, name] of [
    ['desk.save', '출입구 저장'], ['check.scan', '출입 처리'], ['form.publish', '참가 신청 열기'], ['form.close', '신청 그만 받기'],
    ['notice.publish', '공지 올리기·내리기'], ['reward.create', '경품 등록'], ['template.delete', '템플릿 삭제'],
    ['screen.create', 'TV 추가'], ['message.record-provider-check', '발송 업체 확인 결과 기록'], ['report.publish', '보고서 공유'],
  ]) assert.equal(commandName(command), name);
  assert.equal(commandName('message.create'), commandName('message.create-charset-reviewed'), '같은 단추가 부르는 명령은 같은 이름이다');
});

test('모르는 명령은 이름을 지어내지 않는다', () => {
  for (const unknown of ['someday.new-command', 'participant.future-key', 'constructor', 'toString', '', null, undefined]) assert.equal(commandName(unknown), null);
});

test('활동 기록·처리 결과 확인·조직 전환 안내가 같은 이름표를 쓴다', () => {
  for (const file of ['app/console/team/OperationsPanels.tsx', 'app/ui/OperatorReceiptRecovery.tsx', 'app/OrganizationSwitcher.tsx']) {
    const source = readWeb(file);
    assert.match(source, /import \{ commandName \} from "(?:\.\.\/)+lib\/command-names"/u, `${file}: 공용 이름표`);
    // 저만의 이름표를 다시 만들면 세 곳이 또 갈라진다.
    assert.doesNotMatch(source, /"(?:desk\.save|report\.publish|notice\.publish|reward\.create)":\s*"/u, `${file}: 따로 적은 이름 없음`);
  }
});

test('활동 기록은 모르는 명령을 「기록된 작업」으로 말하고 원래 값은 눌러야 보인다', () => {
  const panels = readWeb('app/console/team/OperationsPanels.tsx');
  assert.match(panels, /const unmapped = commandName\(entry\.type\) === null;/u);
  assert.match(panels, /기록된 작업/u);
  assert.match(panels, /<details className=\{teamStyles\.activityTech\}>/u);
  assert.match(panels, /<code>\{entry\.type\}<\/code>/u);
});
