'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');

const web = path.resolve(__dirname, '../apps/web');
const ts = createRequire(path.join(web, 'package.json'))('typescript');
const originalTsLoader = require.extensions['.ts'];
require.extensions['.ts'] = (module, filename) => {
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(output.outputText, filename);
};
const { configuredPublicBase } = require('../apps/web/lib/public-origin.ts');
if (originalTsLoader) require.extensions['.ts'] = originalTsLoader;
else delete require.extensions['.ts'];

const { publicOrigin } = require('../server/public-origin.js');

test('the console reads the configured public address by the server rule', () => {
  const cases = [
    '', '   ', 'not a url', 'ftp://example.com', 'javascript:alert(1)',
    'https://user:pw@events.example.com', 'https://events.example.com/?a=1', 'https://events.example.com/#x',
    'https://events.example.com', 'https://events.example.com/', 'https://events.example.com/app/', 'http://192.168.0.10:8777',
  ];
  for (const raw of cases) {
    const env = { EVENTOUCH_PUBLIC_URL: raw };
    assert.equal(configuredPublicBase(env), publicOrigin(env), `same result as the server for "${raw}"`);
  }
  assert.equal(configuredPublicBase({}), null);
  assert.equal(configuredPublicBase({ EVENTOUCH_PUBLIC_URL: 'https://events.example.com/app/' }), 'https://events.example.com/app');
});

test('every address handed to participants uses the configured public address before the console address', () => {
  const event = (file) => fs.readFileSync(path.join(web, 'app/console/events/[id]', file), 'utf8');
  assert.match(event('page/AttendeeGuideQr.tsx'), /new URL\(`\$\{publicBase \?\? window\.location\.origin\}\/event\/\$\{encodeURIComponent\(slug\)\}`\)/u, 'a path in the public address is kept');
  assert.match(event('operations/DeskPoster.tsx'), /new URL\(`\$\{publicBase \?\? window\.location\.origin\}\/event/u);
  for (const file of ['form/IntakeSteps.tsx', 'form/FormHome.tsx', 'participants/ParticipantList.tsx']) {
    assert.match(event(file), /registerUrl\(publicBase \?\? window\.location\.origin, /u, `${file}: the application link`);
    assert.doesNotMatch(event(file), /registerUrl\(window\.location\.origin/u);
  }
  // 「새 행사」 끝에서도 같은 창이 신청 링크를 준다.
  const consoleFile = (file) => fs.readFileSync(path.join(web, 'app/console', file), 'utf8');
  assert.match(consoleFile('page.tsx'), /<ConsoleHome publicBase=\{configuredPublicBase\(\)\} \/>/u);
  assert.match(consoleFile('CreateEventDialog.tsx'), /<IntakeSteps eventId=\{made\} publicBase=\{publicBase\}/u);
  for (const page of ['page/page.tsx', 'operations/page.tsx', 'booths/page.tsx', 'form/page.tsx', 'participants/page.tsx', 'participants/register/page.tsx']) {
    assert.match(event(page), /publicBase=\{configuredPublicBase\(\)\}/u, page);
  }
});
