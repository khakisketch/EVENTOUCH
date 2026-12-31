'use strict';

// 참가 신청 화면은 한 화면에 하나씩 묻게 되면서 여러 파일로 나뉘었다(2026-12-29). 원문을 읽는 검사는 이것으로 한꺼번에 읽는다.
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', '..', 'apps', 'web', 'app', 'event', '[slug]', 'register');
const FILES = ['RegisterForm.tsx', 'use-application.ts', 'ask-parts.tsx', 'apply-model.ts'];

function readRegisterSource() {
  return FILES.map((name) => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n')).join('\n');
}

module.exports = { readRegisterSource };
