'use strict';

// 문자·알림톡 화면의 소스를 한 덩어리로 읽는다. 소스를 보는 시험은 어느 파일에 있는지가 아니라 화면이 지키는 것을 확인하므로 폴더 전체를 이 도우미로 읽는다.
// 순서는 그대로 둔다: 함께 쓰는 것 → 보낸 내역 → 보내기 → 템플릿 설정 → 화면을 잇는 MessagingWorkspace.
const fs = require('node:fs');
const path = require('node:path');

const MESSAGES_DIR = path.join(__dirname, '..', '..', 'apps', 'web', 'app', 'console', 'events', '[id]', 'messages');
const SPLIT_DIRS = ['shared', 'list', 'send', 'templates'];

const filesOf = (dir, kind) => fs.readdirSync(path.join(MESSAGES_DIR, dir)).filter((name) => kind.test(name)).sort().map((name) => path.join(MESSAGES_DIR, dir, name));
const read = (files) => files.map((file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).join('\n');

/** MessagingWorkspace.tsx 말고 화면을 이루는 파일들(apps/web/app 기준 경로). */
function messageSplitSourceFiles() {
  return SPLIT_DIRS.flatMap((dir) => filesOf(dir, /\.tsx?$/u)).map((file) => path.relative(path.join(MESSAGES_DIR, '..', '..', '..', '..'), file).split(path.sep).join('/'));
}

function readMessageWorkspaceSource() {
  return read([...SPLIT_DIRS.flatMap((dir) => filesOf(dir, /\.tsx?$/u)), path.join(MESSAGES_DIR, 'MessagingWorkspace.tsx')]);
}

function readMessageStyles() {
  return read(SPLIT_DIRS.flatMap((dir) => filesOf(dir, /\.module\.css$/u)));
}

module.exports = { MESSAGES_DIR, readMessageStyles, messageSplitSourceFiles, readMessageWorkspaceSource };
