const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const directory = path.join(__dirname, '../apps/web/app/console/events/[id]/operations');
const read = (name) => fs.readFileSync(path.join(directory, name), 'utf8');

test('only available self-scan booth rows offer their own print preview', () => {
  const workspace = read('OperationsWorkspace.tsx');
  const row = workspace.slice(workspace.indexOf('headingId="ops-booths"'), workspace.indexOf('headingId="ops-booth-mode"'));
  assert.match(row, /stampMode === "SELF" && !boothBlocked && state\.stage !== "ENDED" && \(booth\.status === "OPEN" \|\| booth\.status === "WAITING"\)/);
  assert.match(row, /<BoothPoster eventId=\{eventId\} eventName=\{state\.eventName\} boothId=\{booth\.id\} boothName=\{booth\.name\} zone=\{booth\.zone\}/);
  assert.match(workspace, /const boothBlocked = archived \|\| !canWriteBooth \|\| operationLocked/);
});

test('the booth poster uses the existing self code and shares the isolated desk print sheet', () => {
  const source = read('DeskPoster.tsx');
  const booth = source.slice(source.indexOf('export function BoothPoster'));
  assert.match(booth, /<QRCode value=\{`ET:BOOTH:\$\{eventId\}:\$\{boothId\}`\}/);
  assert.match(booth, /부스 인증에서 카메라 켜기/);
  assert.match(booth, /이전 안내판의 QR은 유효합니다/);
  assert.doesNotMatch(booth, /fetch\(|runCommand|window\.location|ticket/i);
  assert.match(source, /window\.print\(\)/);
  assert.match(source, /createPortal\(<article className=\{styles\.printSheet\}>\{children\}<\/article>, document\.body\)/);
  const css = read('desk-poster.module.css');
  assert.match(css, /@media print \{[\s\S]*:has\(> \.printSheet\) > :not\(\.printSheet\) \{ display: none !important; \}/);
});
