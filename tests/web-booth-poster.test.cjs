const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const directory = path.join(__dirname, '../apps/web/app/console/events/[id]/operations');
const read = (name) => fs.readFileSync(path.join(directory, name), 'utf8');

test('only available self-scan booth rows offer their own print preview', () => {
  const workspace = read('OperationsWorkspace.tsx');
  const row = workspace.slice(workspace.indexOf('headingId="ops-booths"'), workspace.indexOf('headingId="ops-booth-mode"'));
  assert.match(row, /effective === "SELF" && !boothBlocked && state\.stage !== "ENDED" && \(booth\.status === "OPEN" \|\| booth\.status === "WAITING"\)/);
  assert.match(row, /<BoothPoster eventName=\{state\.eventName\} slug=\{state\.eventSlug\} boothId=\{booth\.id\} boothName=\{booth\.name\} zone=\{booth\.zone\} publicBase=\{publicBase\}/);
  assert.match(workspace, /const boothBlocked = archived \|\| !canWriteBooth \|\| operationLocked/);
});

test('the booth poster uses the fixed booth link, offers a PNG, and shares the isolated desk print sheet', () => {
  const source = read('DeskPoster.tsx');
  const booth = source.slice(source.indexOf('export function BoothPoster'));
  assert.match(booth, /\/home\?view=stamp&booth=\$\{encodeURIComponent\(boothId\)\}/);
  assert.match(booth, /<QRCode value=\{url\}/);
  assert.match(booth, /action=\{<ProductButton type="button" variant="secondary" onClick=\{savePng\}>PNG 저장<\/ProductButton>\}/);
  assert.match(source, /footer=\{<>\{action\}<ProductButton type="button" variant="primary" onClick=\{print\}>인쇄하기<\/ProductButton><\/>\}/, 'PNG 저장 sits right beside 인쇄하기 (owner 2026-12-23)');
  assert.match(booth, /toBlob/);
  assert.match(booth, /인증하기/);
  assert.match(booth, /이전 안내판의 QR은 유효합니다/);
  assert.doesNotMatch(booth, /fetch\(|runCommand|ticket/i);
  assert.match(source, /window\.print\(\)/);
  assert.match(source, /createPortal\(<article className=\{styles\.printSheet\}>\{children\}<\/article>, document\.body\)/);
  const css = read('desk-poster.module.css');
  assert.match(css, /@media print \{[\s\S]*:has\(> \.printSheet\) > :not\(\.printSheet\) \{ display: none !important; \}/);
});

test('a long booth name steps the printed title down instead of overflowing the sheet', () => {
  const source = read('DeskPoster.tsx');
  assert.match(source, /count > 28 \? "xlong" : count > 16 \? "long" : count > 8 \? "medium" : "short"/);
  assert.match(source, /<h1 className=\{styles\.title\} data-length=\{titleLength\(boothName\)\}>\{boothName\}<\/h1>/);
  const css = read('desk-poster.module.css');
  assert.match(css, /\.title \{[^}]*overflow-wrap: anywhere;/);
  for (const [size, vmin] of [['medium', 8], ['long', 6], ['xlong', 4.8]]) {
    assert.match(css, new RegExp(`\\.printSheet \\.title\\[data-length="${size}"\\] \\{ font-size: ${vmin}vmin; \\}`));
  }
  // The paper size, QR content and page rule stay as they were.
  assert.match(css, /@page deskPoster \{ margin: 0; \}/);
  assert.match(css, /\.printSheet \.title \{ max-width: 100%; font-size: 10vmin; \}/);
});
